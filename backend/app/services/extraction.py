import io
import re
import time
from datetime import date as calendar_date

import pdfplumber
import pytesseract
from PIL import Image

MAX_PIXELS = 20_000_000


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


def read_document_detailed(data: bytes, filename: str, lang: str | None = None) -> tuple[str, str, dict]:
    """Extract text from document while preserving page boundaries, extraction provenance, and warnings."""
    suffix = filename.lower().rsplit('.', 1)[-1]
    tess_lang = validate_ocr_language(lang)
    start_time = time.monotonic()
    deadline = start_time + 120  # Total 120s processing deadline for multi-page jobs

    if suffix == 'txt':
        try:
            text = data.decode('utf-8')
        except UnicodeDecodeError as exc:
            raise ValueError('UTF-8 encoding required for plain text files.') from exc
        meta = {
            'method': 'direct_text',
            'ocr_lang': None,
            'policy_version': '1.0',
            'warnings': [],
            'pages': [{'page_number': 1, 'method': 'direct_text', 'length': len(text), 'has_warning': False}],
        }
        return text, 'text/plain', meta

    if suffix == 'pdf' and data.startswith(b'%PDF'):
        with pdfplumber.open(io.BytesIO(data)) as pdf:
            if len(pdf.pages) > 20:
                raise ValueError('Please upload a PDF with 20 pages or fewer.')
            pages_info = []
            text_chunks = []
            warnings = []
            for idx, page in enumerate(pdf.pages, 1):
                if time.monotonic() > deadline:
                    warnings.append(
                        f'Processing deadline exceeded at page {idx}; remaining pages were omitted.'
                    )
                    break
                page_text = page.extract_text() or ''
                method = 'direct_text'
                page_warning = None
                if not page_text.strip():
                    try:
                        resolution = page_resolution(page)
                        if resolution < 30:
                            raise ValueError('the page is too large to scan')
                        page_text = pytesseract.image_to_string(
                            page.to_image(resolution=resolution).original, lang=tess_lang, timeout=20
                        )
                        method = 'tesseract_ocr'
                    except Exception as ocr_err:
                        page_warning = f'Page {idx} OCR failed: {ocr_err}'
                        warnings.append(page_warning)
                        page_text = ''
                pages_info.append(
                    {
                        'page_number': idx,
                        'method': method,
                        'length': len(page_text),
                        'has_warning': bool(page_warning),
                        'warning': page_warning,
                    }
                )
                if page_text:
                    text_chunks.append(f'--- Page {idx} ---\n{page_text}')

            full_text = '\n\n'.join(text_chunks)
            primary_method = (
                'mixed_pdf' if any(p['method'] == 'tesseract_ocr' for p in pages_info) else 'direct_text'
            )
            meta = {
                'method': primary_method,
                'ocr_lang': tess_lang if primary_method != 'direct_text' else None,
                'policy_version': '1.0',
                'warnings': warnings,
                'pages': pages_info,
            }
            return full_text, 'application/pdf', meta

    if suffix in ('png', 'jpg', 'jpeg'):
        with Image.open(io.BytesIO(data), formats=('PNG', 'JPEG')) as image:
            if image.format not in ('PNG', 'JPEG') or image.width * image.height > MAX_PIXELS:
                raise ValueError('Use a PNG or JPEG image under 20 megapixels.')
            media = 'image/png' if image.format == 'PNG' else 'image/jpeg'
            text = str(pytesseract.image_to_string(image, lang=tess_lang, timeout=30))
            meta = {
                'method': 'tesseract_ocr',
                'ocr_lang': tess_lang,
                'policy_version': '1.0',
                'warnings': [],
                'pages': [
                    {'page_number': 1, 'method': 'tesseract_ocr', 'length': len(text), 'has_warning': False}
                ],
            }
            return text, media, meta

    raise ValueError('Supported files: PDF, PNG, JPG and UTF-8 TXT.')


def read_document(data: bytes, filename: str) -> tuple[str, str]:
    text, media, _ = read_document_detailed(data, filename)
    return text, media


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
                parts = dict(zip(order, match.groups()))
                try:
                    month = int(parts['m']) if 'm' in parts else MONTHS.get(parts['mon'][:3].lower())
                    if not month:
                        continue
                    value = calendar_date(int(parts['y']), month, int(parts['d']))
                except (ValueError, KeyError):
                    continue
                if 1950 <= value.year <= calendar_date.today().year + 1:
                    return value.isoformat()
    return None


def metadata(text: str) -> dict:
    """Best-effort type, date and provider. Unknown values stay unknown; people correct them later."""
    lower = text.lower()
    kind = 'Other'
    for term, label in KINDS:
        if re.search(r'\b' + re.escape(term) + r'\b', lower):
            kind = label
            break
    provider = None
    labelled = PROVIDER_LINE.search(text)
    if labelled:
        provider = labelled.group(1).strip()
    else:
        for line in text.splitlines()[:12]:
            if PROVIDER_WORDS.search(line) and len(line.strip()) <= 80:
                provider = line.strip(' -:\t')
                break
    return {'kind': kind, 'date': _parse_date(text), 'provider': provider[:160] if provider else None}
