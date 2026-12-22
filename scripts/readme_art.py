"""Draws the animated pictures of the README, in light and dark, into docs/images/art.

    pip install fonttools brotli
    python scripts/readme_art.py

GitHub shows SVG files as pictures, which cannot load fonts, so words are written as outlines taken from the
website's own fonts (run `npm ci --prefix frontend` first). People who prefer reduced motion see the last frame.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from functools import cached_property
from itertools import pairwise
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[1]
FONTS = ROOT / 'frontend/node_modules/@fontsource'
OUT = ROOT / 'docs/images/art'
HAIR = 1.4

# The same values as frontend/src/styles/tokens.css
THEMES = {
    'light': {'paper': '#ffffff', 'ink': '#111111', 'mute': '#666666', 'band': '#e6e6e6', 'clash': '#c4261d'},
    'dark': {'paper': '#111111', 'ink': '#f2f2f0', 'mute': '#a3a3a1', 'band': '#2a2a2a', 'clash': '#ff5a4f'},
}


class Face:
    def __init__(self, file: str, tracking: float = 0):
        self.font = TTFont(FONTS / file)
        self.tracking = tracking  # in em
        self.units = self.font['head'].unitsPerEm

    @cached_property
    def glyphs(self):
        return self.font.getGlyphSet()

    def outline(self, words: str, x: float, y: float, size: float, anchor: str = 'start') -> str:
        scale, cmap = size / self.units, self.font.getBestCmap()
        names = [cmap[ord(c)] for c in words]
        steps = [self.glyphs[n].width * scale + self.tracking * size for n in names]
        width = sum(steps) - self.tracking * size
        x -= {'start': 0, 'middle': width / 2, 'end': width}[anchor]
        pen = SVGPathPen(self.glyphs, ntos=lambda n: f'{n:.1f}'.rstrip('0').rstrip('.'))
        for name, step in zip(names, steps, strict=True):
            self.glyphs[name].draw(TransformPen(pen, (scale, 0, 0, -scale, x, y)))
            x += step
        return pen.getCommands()


DISPLAY = Face('federo/files/federo-latin-400-normal.woff2')
LABEL = Face('barlow-semi-condensed/files/barlow-semi-condensed-latin-600-normal.woff2', tracking=0.14)
TEXT = Face('barlow/files/barlow-latin-400-normal.woff2')
STRONG = Face('barlow/files/barlow-latin-600-normal.woff2')


@dataclass
class Picture:
    """An SVG whose animations share one loop. Times are seconds from the start of the loop."""

    width: int
    height: int
    seconds: float
    title: str
    theme: dict[str, str]
    parts: list[str] = field(default_factory=list)
    rules: list[str] = field(default_factory=list)
    count: int = 0

    def animate(self, frames: list[tuple[float, str]]) -> str:
        """Returns a class that plays the frames. The last one is what stays when motion is off."""
        self.count += 1
        name = f'a{self.count}'
        steps = ''.join(f'{at / self.seconds * 100:.2f}%{{{css}}}' for at, css in frames)
        self.rules.append(
            f'@keyframes {name}{{{steps}}}.{name}{{animation:{name} {self.seconds}s linear infinite}}'
        )
        return name

    def add(self, markup: str) -> None:
        self.parts.append(markup)

    def words(
        self, face: Face, words: str, x: float, y: float, size: float, color='ink', anchor='start', cls=''
    ) -> None:
        self.add(
            f'<path class="{cls}" fill="{self.theme[color]}" d="{face.outline(words, x, y, size, anchor)}"/>'
        )

    def line(self, x1: float, y1: float, x2: float, y2: float, color='ink', extra='') -> None:
        self.add(
            f'<path d="M{x1} {y1}L{x2} {y2}" stroke="{self.theme[color]}" stroke-width="{HAIR}" {extra}/>'
        )

    def box(self, x, y, w, h, fill='paper', stroke='ink', cls='') -> None:
        paint = self.theme.get(fill, f'url(#{fill})')
        edge = f'stroke="{self.theme[stroke]}" stroke-width="{HAIR}"' if stroke else ''
        self.add(f'<rect class="{cls}" x="{x}" y="{y}" width="{w}" height="{h}" fill="{paint}" {edge}/>')

    def shown(self, start: float, end: float | None = None, fade: float = 0.25) -> str:
        """Visible from `start` until `end`, or until the loop begins again."""
        rest = self.seconds
        frames = [(0, 'opacity:0'), (start, 'opacity:0'), (start + fade, 'opacity:1')]
        if end is None:
            frames += [(rest - 0.5, 'opacity:1'), (rest, 'opacity:0')]
        else:
            frames += [(end, 'opacity:1'), (end + fade, 'opacity:0'), (rest, 'opacity:0')]
        return self.animate(frames)

    def wiped(self, start: float, end: float) -> str:
        """Grows from left to right, then stays until the loop begins again."""
        rest = self.seconds
        return 'w ' + self.animate(
            [
                (0, 'transform:scaleX(0);opacity:1'),
                (start, 'transform:scaleX(0);opacity:1'),
                (end, 'transform:scaleX(1);opacity:1'),
                (rest - 0.5, 'transform:scaleX(1);opacity:1'),
                (rest, 'transform:scaleX(1);opacity:0'),
            ]
        )

    def render(self) -> str:
        t = self.theme
        hatch = f'<path d="M-2 10L10 -2M6 14L14 6M-6 6L6 -6" stroke="{t["ink"]}" stroke-width="1.5"/>'
        cross = f'<path d="M-2 10L10 -2M-2 -2L10 10" stroke="{t["clash"]}" stroke-width="1.5"/>'
        dots = f'<circle cx="3" cy="3" r="1.2" fill="{t["ink"]}"/>'
        pattern = '<pattern id="{}" width="{n}" height="{n}" patternUnits="userSpaceOnUse"><rect width="{n}" height="{n}" fill="{}"/>{}</pattern>'
        defs = ''.join(
            pattern.format(name, t['paper'], mark, n=n)
            for name, mark, n in (('hatch', hatch, 8), ('cross', cross, 8), ('dots', dots, 6))
        )
        style = (
            '.w{transform-box:fill-box;transform-origin:left}'
            + ''.join(self.rules)
            + '@media(prefers-reduced-motion:reduce){*{animation:none!important}.once{opacity:0}}'
        )
        return (
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {self.width} {self.height}" role="img" fill="none">'
            f'<title>{self.title}</title><defs>{defs}</defs><style>{style}</style>'
            f'<rect x="1" y="1" width="{self.width - 2}" height="{self.height - 2}" fill="{t["paper"]}" stroke="{t["ink"]}" stroke-width="{HAIR}"/>'
            + ''.join(self.parts)
            + '</svg>\n'
        )


def hero(theme: dict[str, str]) -> Picture:
    """The name, and one visit written on a staff: each step fills in, and a conflict is found and resolved."""
    p = Picture(1200, 460, 14, 'HealthBridge. A clearer path to care.', theme)
    p.words(DISPLAY, 'HEALTHBRIDGE', 72, 170, 112)
    p.words(
        TEXT,
        'A clearer path to care, for patients and the clinics that look after them.',
        78,
        222,
        25,
        'mute',
    )
    top, height = 306, 44
    for y in (top - 9, top + height + 9):
        p.line(72, y, 1128, y)
    steps = [
        ('VISIT DETAILS', 72, 236, 0.6, 2.4),
        ('RECORDS', 322, 176, 2.6, 4.0),
        ('BRIEF', 512, 116, 4.2, 5.2),
        ('REVIEW', 642, 176, 5.4, 9.0),
        ('INSTRUCTIONS', 832, 296, 9.2, 11.2),
    ]
    first, last = steps[0], steps[-1]
    run = p.animate(
        [
            (0, 'transform:translateX(0);opacity:0'),
            (0.5, 'transform:translateX(0);opacity:1'),
            *[
                frame
                for _, x, w, start, end in steps
                for frame in (
                    (start, f'transform:translateX({x - first[1]}px);opacity:1'),
                    (end, f'transform:translateX({x + w - first[1]}px);opacity:1'),
                )
            ],
            (12, f'transform:translateX({last[1] + last[2] - first[1]}px);opacity:0'),
            (14, 'transform:translateX(0);opacity:0'),
        ]
    )
    p.box(first[1] - 16, top - 20, 32, height + 40, 'band', '', f'once {run}')
    for name, x, w, start, end in steps:
        p.box(x, top, w, height)
        if name == 'REVIEW':
            p.box(x, top, w, height, 'cross', 'clash', f'once {p.shown(start, 7.6)}')
            start = 7.8
        p.box(x, top, w, height, 'ink', 'ink', p.wiped(start, end))
        p.words(LABEL, name, x, top + height + 44, 15)
    note = f'once {p.shown(5.5, 7.6)}'
    p.words(TEXT, 'Two records disagree about an allergy', 642, top - 26, 17, 'clash', cls=note)
    return p


def day(theme: dict[str, str]) -> Picture:
    """One morning at the clinic. Every lane is a person, and a block is as long as the work takes."""
    p = Picture(1200, 560, 15, 'One visit, from the patient’s home to the last instruction', theme)
    left, right, first, last = 220, 1144, 0.6, 12.0
    lanes = ['PATIENT', 'FRONT DESK', 'NURSE', 'DOCTOR', 'LABORATORY']
    row = {name: 64 + i * 98 for i, name in enumerate(lanes)}
    blocks = [
        ('PATIENT', 220, 176, 'Describes the problem,', 'adds reports'),
        ('FRONT DESK', 396, 84, 'Gives', 'a token'),
        (
            'NURSE',
            480,
            92,
            'Measures',
        ),
        ('DOCTOR', 572, 148, 'Reads the brief,', 'orders a test'),
        (
            'LABORATORY',
            720,
            124,
            'Runs the test',
        ),
        ('DOCTOR', 844, 108, 'Prescribes', 'and signs'),
        ('FRONT DESK', 952, 76, 'Takes', 'payment'),
        ('PATIENT', 952, 192, 'Reads the instructions,', 'takes the medicines'),
    ]

    def at(x: float) -> float:
        return first + (x - left) / (right - left) * (last - first)

    band = p.animate(
        [
            (0, 'transform:translateX(0);opacity:0'),
            (first, 'transform:translateX(0);opacity:1'),
            (last, f'transform:translateX({right - left}px);opacity:1'),
            (last + 0.6, f'transform:translateX({right - left}px);opacity:0'),
            (15, 'transform:translateX(0);opacity:0'),
        ]
    )
    p.box(left - 14, 34, 28, 492, 'band', '', f'once {band}')
    for name, y in row.items():
        p.words(LABEL, name, 40, y + 20, 15)
        p.line(left, y + 5, right, y + 5)
        p.line(left, y + 23, right, y + 23)
    for (one, x, w, *_), (two, *_rest) in pairwise(blocks):
        end = x + w
        if two == 'PATIENT':
            one, end = 'DOCTOR', 952
        a, b = sorted((row[one], row[two]))
        p.line(end, a + 28, end, b, extra=f'stroke-dasharray="3 4" class="{p.shown(at(end))}"')
    for name, x, w, *caption in blocks:
        y = row[name]
        p.box(x, y, w, 28)
        p.box(x, y, w, 28, 'ink', 'ink', p.wiped(at(x), at(x + w)))
        for i, words in enumerate(caption):
            p.words(TEXT, words, x + 8, y + 48 + i * 18, 14.5, 'mute')
    return p


def brief(theme: dict[str, str]) -> Picture:
    """Two documents disagree. The brief shows both, and the doctor settles it."""
    p = Picture(
        1200, 430, 12, 'Every line of a brief is quoted from its source, and disagreements are shown', theme
    )
    sources = [
        (48, 'Allergy list', '“Penicillin: itchy rash as a child”'),
        (232, 'Discharge summary', '“No known drug allergies”'),
    ]
    for i, (y, name, quote) in enumerate(sources):
        p.box(48, y, 420, 150)
        p.words(LABEL, name.upper(), 72, y + 34, 14)
        for j, w in enumerate((330, 372)):
            p.box(72, y + 52 + j * 14, w, 3, 'band', '')
        p.box(66, y + 84, 366, 32, 'band', '', p.wiped(0.6 + i * 0.9, 1.4 + i * 0.9))
        p.words(TEXT, quote, 74, y + 106, 19)
        p.box(72, y + 128, 250, 3, 'band', '')
        path = f'M468 {y + 100}H560V{160 + i * 62}H652'
        draw = p.animate(
            [
                (0, 'stroke-dashoffset:1;opacity:1'),
                (1.6 + i * 0.9, 'stroke-dashoffset:1;opacity:1'),
                (2.6 + i * 0.9, 'stroke-dashoffset:0;opacity:1'),
                (11.5, 'stroke-dashoffset:0;opacity:1'),
                (12, 'stroke-dashoffset:0;opacity:0'),
            ]
        )
        p.add(
            f'<path class="{draw}" d="{path}" pathLength="1" stroke-dasharray="1" stroke="{theme["ink"]}" stroke-width="{HAIR}"/>'
        )
    p.box(652, 48, 500, 334)
    p.words(DISPLAY, 'ASHA RAO', 680, 104, 38)
    for i, (_, name, quote) in enumerate(sources):
        cls = p.shown(2.6 + i * 0.9)
        p.words(TEXT, quote, 680, 158 + i * 62, 20, cls=cls)
        p.words(TEXT, name, 680, 181 + i * 62, 15, 'mute', cls=cls)
    p.line(680, 268, 1124, 268, 'band')
    p.box(680, 296, 56, 26)
    p.box(680, 296, 56, 26, 'cross', 'clash', f'once {p.shown(4.4, 7.4)}')
    p.words(
        STRONG, 'Sources disagree about allergies', 754, 316, 20, 'clash', cls=f'once {p.shown(4.4, 7.4)}'
    )
    p.box(680, 296, 56, 26, 'ink', 'ink', p.wiped(7.8, 8.6))
    p.words(STRONG, 'Confirmed with the patient', 754, 316, 20, cls=p.shown(7.8))
    p.words(TEXT, 'Brief approved by Dr. Meera Shah', 754, 346, 16, 'mute', cls=p.shown(9.2))
    return p


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for draw in (hero, day, brief):
        for name, theme in THEMES.items():
            file = OUT / f'{draw.__name__}-{name}.svg'
            file.write_text(draw(theme).render())
            print(file.relative_to(ROOT), f'{file.stat().st_size // 1024} KB')


if __name__ == '__main__':
    main()
