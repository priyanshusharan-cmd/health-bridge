"""Outgoing email: one-time codes, invitations and security notices.

MAIL_PROVIDER picks how it leaves: `smtp`, or `brevo` (HTTPS, for hosts that block SMTP ports). Without one,
development prints the message in the API log and production sends nothing.
"""

from __future__ import annotations

import html
import logging
import re
import smtplib
import ssl
from collections import deque
from email.message import EmailMessage
from email.utils import formataddr

import httpx

from ..core.config import get_settings

log = logging.getLogger('healthbridge.mail')
BREVO_ENDPOINT = 'https://api.brevo.com/v3/smtp/email'
SEND_SECONDS = 15
OUTBOX: deque[dict] = deque(maxlen=50)  # development and tests only


def available() -> bool:
    return get_settings().mail_mode != 'off'


def delivers() -> bool:
    return get_settings().mail_mode in ('smtp', 'brevo')


def plain_name(value: str) -> str:
    """Names people typed go into email we send, so they must not carry a link or a line break."""
    value = re.sub(r'\S*(://|www\.)\S*', '', value)
    return ' '.join(re.sub(r'\.(?=\w)', ' ', value).split())[:80]


def send(
    to: str,
    subject: str,
    lines: list[str],
    *,
    code: str | None = None,
    link: tuple[str, str] | None = None,
    reply_to: str = '',
) -> bool:
    """Whether the message was handed over. Never raises: most callers run after the response was sent."""
    settings = get_settings()
    text = '\n\n'.join(
        [lines[0], *([code] if code else []), *([link[1]] if link else []), *lines[1:], 'HealthBridge']
    )
    body = ''.join(
        [
            f'<p>{html.escape(lines[0])}</p>',
            f'<p style="font:600 30px/1.2 Menlo,Consolas,monospace;letter-spacing:.18em;margin:22px 0">{html.escape(code)}</p>'
            if code
            else '',
            f'<p style="margin:22px 0"><a href="{html.escape(link[1], quote=True)}" style="background:#111;color:#fff;padding:12px 18px;text-decoration:none">{html.escape(link[0])}</a></p>'
            if link
            else '',
            *[f'<p>{html.escape(x)}</p>' for x in lines[1:]],
        ]
    )
    page = f'<div style="font:16px/1.55 Helvetica,Arial,sans-serif;color:#111;max-width:480px;margin:24px auto">{body}<p style="border-top:1px solid #111;padding-top:12px;font-size:13px">HealthBridge</p></div>'
    try:
        if settings.mail_mode == 'console':
            OUTBOX.append(
                {'to': to, 'subject': subject, 'text': text, 'code': code, 'link': link[1] if link else None}
            )
            log.info(
                'EMAIL (not sent: no mail service is set up on this computer)\nTo: %s\nSubject: %s\n\n%s\n',
                to,
                subject,
                text,
            )
        elif settings.mail_mode == 'smtp':
            _smtp(to, subject, text, page, reply_to)
        elif settings.mail_mode == 'brevo':
            _brevo(to, subject, text, page, reply_to)
        else:
            return False
    except Exception as exc:
        log.error(
            'email could not be sent', extra={'provider': settings.mail_mode, 'error': type(exc).__name__}
        )
        return False
    return True


def _smtp(to: str, subject: str, text: str, page: str, reply_to: str) -> None:
    s = get_settings()
    message = EmailMessage()
    message['From'], message['To'], message['Subject'] = (
        formataddr((s.mail_from_name, s.mail_from)),
        to,
        subject,
    )
    if reply_to:
        message['Reply-To'] = reply_to
    message.set_content(text)
    message.add_alternative(page, subtype='html')
    context = ssl.create_default_context()
    if s.smtp_port == 465:
        server = smtplib.SMTP_SSL(s.smtp_host, s.smtp_port, timeout=SEND_SECONDS, context=context)
    else:
        server = smtplib.SMTP(s.smtp_host, s.smtp_port, timeout=SEND_SECONDS)
    with server:
        if s.smtp_port != 465:
            server.starttls(context=context)
        if s.smtp_username:
            server.login(s.smtp_username, s.smtp_password)
        server.send_message(message)


def _brevo(to: str, subject: str, text: str, page: str, reply_to: str) -> None:
    s = get_settings()
    res = httpx.post(
        BREVO_ENDPOINT,
        timeout=SEND_SECONDS,
        headers={'api-key': s.brevo_api_key, 'accept': 'application/json'},
        json={
            'sender': {'name': s.mail_from_name, 'email': s.mail_from},
            'to': [{'email': to}],
            'subject': subject,
            'textContent': text,
            'htmlContent': page,
            **({'replyTo': {'email': reply_to}} if reply_to else {}),
        },
    )
    res.raise_for_status()


NOT_YOU = (
    'If this was not you, someone may know your password. Change it, and do not share this code with anyone.'
)


def register_code(to: str, code: str) -> None:
    send(
        to,
        'Confirm your email',
        [
            'Enter this code to finish creating your HealthBridge account.',
            'It works for 10 minutes. If you did not ask for an account, ignore this email and nothing will be created.',
        ],
        code=code,
    )


def login_code(to: str, code: str) -> None:
    send(
        to,
        'Your sign-in code',
        ['Enter this code to finish signing in on a new device.', 'It works for 10 minutes.', NOT_YOU],
        code=code,
    )


def reset_code(to: str, code: str) -> None:
    send(
        to,
        'Reset your password',
        [
            'Enter this code to choose a new password.',
            'It works for 10 minutes. If you did not ask for this, ignore this email. Your password has not changed.',
        ],
        code=code,
    )


def new_email_code(to: str, code: str) -> None:
    send(
        to,
        'Confirm your new email',
        [
            'Enter this code to use this address for signing in to HealthBridge.',
            'It works for 10 minutes. If you did not ask for this, ignore this email and nothing will change.',
        ],
        code=code,
    )


def address_in_use(to: str) -> None:
    send(
        to,
        'This address already has an account',
        [
            'Someone asked to use this email address for a different HealthBridge account.',
            'It already belongs to your account, so nothing was changed. No action is needed.',
        ],
    )


def email_changed(old: str, new: str) -> None:
    """Goes to the address that no longer signs in, so a change the owner did not make is noticed."""
    send(
        old,
        'Your sign-in email was changed',
        [
            f'Your HealthBridge account now signs in with {new}. This address no longer works for signing in.',
            'If this was not you, contact your clinic straight away so they can secure your record.',
        ],
    )


def record_waiting(to: str, clinics: list[str]) -> None:
    who = ' and '.join(plain_name(name) for name in clinics)
    send(
        to,
        'Your clinic already has a record for you',
        [
            f'{who} registered you with this email address.',
            'To see that record, ask the front desk for your login link. If you create an account first, the link adds the record to it.',
        ],
    )


def already_registered(to: str) -> None:
    send(
        to,
        'You already have an account',
        [
            'We received a request to create a HealthBridge account with this email address.',
            'This address already has an account. Sign in as usual, or use “Forgot your password?” to set a new password.',
            'If you did not make this request, no action is needed.',
        ],
    )


def enquiry(topic: str, name: str, email: str, message: str) -> bool:
    """Pass on a message from the contact page. A reply goes straight to the person who wrote it."""
    return send(
        get_settings().contact_email,
        f'{topic}: message from {plain_name(name)}',
        [f'{plain_name(name)} ({email}) wrote:', *[p for p in message.splitlines() if p.strip()]],
        reply_to=email,
    )


def notice(to: str | None, what: str) -> None:
    if to:
        send(
            to,
            'Your account security changed',
            [what, 'If this was not you, reset your password now and tell your clinic.'],
        )


def invitation(to: str, sender: str, clinic: str, kind: str, url: str) -> None:
    who = f'{plain_name(sender)} at {plain_name(clinic)}' if clinic else plain_name(sender)
    why = {
        'staff': 'invited you to join their team on HealthBridge.',
        'claim': 'set up your patient record. Create a login to see your visits, results and bills.',
    }.get(kind, 'invited you to share your records before your visit.')
    send(
        to,
        'Your invitation to HealthBridge',
        [f'{who} {why}', 'The link works once, for 7 days. If you were not expecting this, ignore it.'],
        link=('Open the invitation', url),
    )
