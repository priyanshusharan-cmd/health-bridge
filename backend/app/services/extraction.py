import io
import re
import time
from datetime import date as calendar_date

import pdfplumber
import pytesseract
from PIL import Image

from ..core import clock

MAX_PIXELS = 20_000_000
MAX_PAGES = 20
MIN_RESOLUTION = 30
PAGE_SECONDS = 20
IMAGE_SECONDS = 30
DOCUMENT_SECONDS = 120


def page_resolution(page) -> int:
    """A PDF page can claim to be five metres wide in 300 bytes. Never render more pixels than a large scan has."""
    inches = max(float(page.width) * float(page.height), 1.0) / 72**2
    return int(min(120, (MAX_PIXELS / inches) ** 0.5))


def get_installed_ocr_languages() -> set[str]:
    try:
        langs = pytesseract.get_languages()
        return set(langs)
    except Exception:
        return {'eng'}


def validate_ocr_language(lang_code: str | None) -> str:
    """Validate and map ISO language code (en, hi, kn) to Tesseract language code (eng, hin, kan)."""
    if not lang_code or lang_code == 'en':
        return 'eng'
    mapping = {'hi': 'hin', 'kn': 'kan', 'eng': 'eng', 'hin': 'hin', 'kan': 'kan'}
    if lang_code not in mapping:
        raise ValueError(
            f"OCR is only supported for English, Hindi, and Kannada. '{lang_code}' is not supported."
        )
    tess_code = mapping[lang_code]
    installed = get_installed_ocr_languages()
    if tess_code not in installed and tess_code != 'eng':
        raise ValueError(f"Tesseract OCR language pack '{tess_code}' is not installed in this environment.")
    return tess_code


def _meta(method: str, ocr_lang: str | None, pages: list[dict], warnings: list[str]) -> dict:
    return {'method': method, 'ocr_lang': ocr_lang, 'warnings': warnings, 'pages': pages}


def _page(number: int, method: str, text: str, warning: str | None = None) -> dict:
    return {
        'page_number': number,
        'method': method,
        'length': len(text),
        'has_warning': bool(warning),
        'warning': warning,
    }


def _read_text(data: bytes) -> tuple[str, str, dict]:
    try:
        text = data.decode('utf-8')
    except UnicodeDecodeError as exc:
        raise ValueError('UTF-8 encoding required for plain text files.') from exc
    return text, 'text/plain', _meta('direct_text', None, [_page(1, 'direct_text', text)], [])


def _read_image(data: bytes, lang: str) -> tuple[str, str, dict]:
    with Image.open(io.BytesIO(data), formats=('PNG', 'JPEG')) as image:
        if image.width * image.height > MAX_PIXELS:
            raise ValueError('Use a PNG or JPEG image under 20 megapixels.')
        media = 'image/png' if image.format == 'PNG' else 'image/jpeg'
        text = str(pytesseract.image_to_string(image, lang=lang, timeout=IMAGE_SECONDS))
    return text, media, _meta('tesseract_ocr', lang, [_page(1, 'tesseract_ocr', text)], [])


def _read_pdf_page(page, number: int, lang: str) -> tuple[str, dict]:
    """The text layer if there is one, else what OCR can see."""
    text = page.extract_text() or ''
    if text.strip():
        return text, _page(number, 'direct_text', text)
    try:
        resolution = page_resolution(page)
        if resolution < MIN_RESOLUTION:
            raise ValueError('the page is too large to scan')
        image = page.to_image(resolution=resolution).original
        text = pytesseract.image_to_string(image, lang=lang, timeout=PAGE_SECONDS)
    except Exception as exc:  # one bad page must not lose the others
        return '', _page(number, 'direct_text', '', f'Page {number} OCR failed: {exc}')
    return text, _page(number, 'tesseract_ocr', text)


def _read_pdf(data: bytes, lang: str) -> tuple[str, str, dict]:
    deadline = time.monotonic() + DOCUMENT_SECONDS
    chunks, pages, warnings = [], [], []
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        if len(pdf.pages) > MAX_PAGES:
            raise ValueError(f'Please upload a PDF with {MAX_PAGES} pages or fewer.')
        for number, page in enumerate(pdf.pages, 1):
            if time.monotonic() > deadline:
                warnings.append(f'Reading took too long. Pages from {number} on were left out.')
                break
            text, info = _read_pdf_page(page, number, lang)
            pages.append(info)
            if info['warning']:
                warnings.append(info['warning'])
            if text:
                chunks.append(f'--- Page {number} ---\n{text}')
    scanned = any(p['method'] == 'tesseract_ocr' for p in pages)
    meta = _meta('mixed_pdf' if scanned else 'direct_text', lang if scanned else None, pages, warnings)
    return '\n\n'.join(chunks), 'application/pdf', meta


def read_document(data: bytes, filename: str, lang: str | None = None) -> tuple[str, str, dict]:
    """Text, media type, and how each page was read. What the file is comes from its bytes, not only its name."""
    suffix = filename.lower().rsplit('.', 1)[-1]
    ocr_lang = validate_ocr_language(lang)
    if suffix == 'txt':
        return _read_text(data)
    if suffix == 'pdf' and data.startswith(b'%PDF'):
        return _read_pdf(data, ocr_lang)
    if suffix in ('png', 'jpg', 'jpeg'):
        return _read_image(data, ocr_lang)
    raise ValueError('Supported files: PDF, PNG, JPG and UTF-8 TXT.')


HEADING_LINES = 4
KINDS = [
    ('discharge', 'Discharge summary'),
    ('lab report', 'Lab report'),
    ('laboratory', 'Lab report'),
    ('complete blood count', 'Lab report'),
    ('haemoglobin', 'Lab report'),
    ('hemoglobin', 'Lab report'),
    ('radiology', 'Imaging'),
    ('x-ray', 'Imaging'),
    ('ultrasound', 'Imaging'),
    ('mri', 'Imaging'),
    ('ct scan', 'Imaging'),
    ('prescription', 'Prescription'),
    ('rx', 'Prescription'),
    ('referral', 'Referral'),
    ('vaccination', 'Vaccination'),
    ('immunization', 'Vaccination'),
    ('consultation', 'Visit note'),
    ('visit note', 'Visit note'),
    ('follow-up', 'Visit note'),
    ('opd', 'Visit note'),
]
MONTHS = {
    m: i
    for i, m in enumerate(
        ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'], 1
    )
}
DATE_PATTERNS = [
    (re.compile(r'\b(\d{4})-(\d{2})-(\d{2})\b'), ('y', 'm', 'd')),
    (re.compile(r'\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b'), ('d', 'm', 'y')),
    (re.compile(r'\b(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})\b'), ('d', 'mon', 'y')),
    (re.compile(r'\b([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})\b'), ('mon', 'd', 'y')),
]
PROVIDER_LINE = re.compile(
    r'^(?:provider|hospital|clinic|facility|laboratory|lab|centre|center)\s*[:\-]\s*(.+)$', re.I | re.M
)
PROVIDER_WORDS = re.compile(
    r'\b(hospital|clinic|diagnostics|laborator(?:y|ies)|health centre|health center|medical centre|nursing home)\b',
    re.I,
)


def _parse_date(text: str) -> str | None:
    labelled = re.search(
        r'^(?:date|report date|visit date|collected on|date of (?:visit|report|discharge))\s*[:\-]\s*(.+)$',
        text,
        re.I | re.M,
    )
    candidates = [labelled.group(1)] if labelled else []
    candidates.append(text[:4000])
    for chunk in candidates:
        for pattern, order in DATE_PATTERNS:
            for match in pattern.finditer(chunk):
                parts = dict(zip(order, match.groups(), strict=True))
                try:
                    month = int(parts['m']) if 'm' in parts else MONTHS.get(parts['mon'][:3].lower())
                    if not month:
                        continue
                    value = calendar_date(int(parts['y']), month, int(parts['d']))
                except (ValueError, KeyError):
                    continue
                if 1950 <= value.year <= clock.today().year + 1:
                    return value.isoformat()
    return None


def _kind(text: str) -> str:
    """Documents say what they are at the top. The rest often mentions other kinds, such as a test ordered."""
    heading = '\n'.join(text.splitlines()[:HEADING_LINES])
    for part in (heading.lower(), text.lower()):
        for term, label in KINDS:
            if re.search(rf'\b{re.escape(term)}\b', part):
                return label
    return 'Other'


def metadata(text: str) -> dict:
    """Best-effort type, date and provider. Unknown values stay unknown; people correct them later."""
    provider = None
    labelled = PROVIDER_LINE.search(text)
    if labelled:
        provider = labelled.group(1).strip()
    else:
        for line in text.splitlines()[:12]:
            if PROVIDER_WORDS.search(line) and len(line.strip()) <= 80:
                provider = line.strip(' -:\t')
                break
    return {'kind': _kind(text), 'date': _parse_date(text), 'provider': provider[:160] if provider else None}
