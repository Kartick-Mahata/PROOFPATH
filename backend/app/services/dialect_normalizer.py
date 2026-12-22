"""Deterministic, zero-network regional dialect and inspection language decoder."""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from typing import Literal

LanguageProfile = Literal["bn-rarh", "bn-IN", "hi-IN", "en-IN"]
UrgencyLevel = Literal["critical", "warning", "normal"]

PROFILE_LABELS: dict[LanguageProfile, str] = {
    "bn-rarh": "Purulia / Bankura Rarh Bengali (bn-rarh)",
    "bn-IN": "Standard Bengali (bn-IN)",
    "hi-IN": "Hindi (hi-IN)",
    "en-IN": "English (en-IN)",
}

_DIGIT_TRANSLATION = str.maketrans(
    "০১২৩৪৫৬৭৮৯०१२३४५६७८९",
    "01234567890123456789",
)

# Longest multi-word Purulia / Bankura Rarh-Manbhum phrases first so safety
# semantics resolve accurately before word-level morphological rules.
_RARH_PHRASE_RULES: tuple[tuple[str, str], ...] = tuple(
    (unicodedata.normalize("NFC", src), unicodedata.normalize("NFC", dst))
    for src, dst in (
        ("কারেন্ট বন্ধ করো", "জরুরি সতর্কতা (বিদ্যুৎ বন্ধ করুন)"),
        ("কোনো গড়বড় নাই", "কোনো ত্রুটি নেই"),
        ("ধোঁয়া বাইর হইছে", "ধোঁয়া বের হচ্ছে"),
        ("ধোঁয়া বের হইছে", "ধোঁয়া বের হচ্ছে"),
        ("ধোঁয়া উঠত্যেছে", "ধোঁয়া বের হচ্ছে"),
        ("কাজ সারা হই গেছে", "কাজ সম্পন্ন হয়েছে"),
        ("তেল পড়ত্যেছে", "তেল লিক হচ্ছে"),
        ("তেল ঝরত্যেছে", "তেল লিক হচ্ছে"),
        ("বেশি গরম হইছে", "অতিরিক্ত তাপমাত্রা"),
        ("তাপ বাড়ি গেছে", "অতিরিক্ত তাপমাত্রা"),
        ("কাজ হই গেছে", "কাজ সম্পন্ন হয়েছে"),
        ("সারা হই গেছে", "কাজ সম্পন্ন হয়েছে"),
        ("কাজ শেষ হইছে", "কাজ সম্পন্ন হয়েছে"),
        ("কারেন্ট কাটো", "জরুরি সতর্কতা"),
        ("তেল চুঁইছে", "তেল লিক হচ্ছে"),
        ("তেল গড়াইছে", "তেল লিক হচ্ছে"),
        ("গরম হইছে", "অতিরিক্ত তাপমাত্রা"),
        ("গড়বড় আছে", "ত্রুটি রয়েছে"),
        ("বিপদ আছে", "জরুরি সতর্কতা"),
        ("ভালো নাই", "ভালো নেই"),
        ("ঠিক নাই", "ঠিক নেই"),
    )
)

# Word-level Rarh-Manbhum / Purulia-Bankura lexical & grammatical normalizations.
_RARH_WORD_RULES: tuple[tuple[str, str], ...] = tuple(
    (unicodedata.normalize("NFC", src), unicodedata.normalize("NFC", dst))
    for src, dst in (
        ("করত্যেছে", "করছে"),
        ("পড়ত্যেছে", "পড়ছে"),
        ("দেখত্যেছি", "দেখছি"),
        ("চলত্যেছে", "চলছে"),
        ("জ্বলত্যেছে", "জ্বলছে"),
        ("হামাদের", "আমাদের"),
        ("হইছে", "হয়েছে"),
        ("হামার", "আমার"),
        ("তোহার", "তোমার"),
        ("হামি", "আমি"),
        ("বাইর", "বের"),
        ("আইজ", "আজ"),
        ("হেইটা", "ওইটা"),
        ("বেজায়", "অত্যন্ত"),
        ("নাই", "নেই"),
    )
)

# Hindi safety phrase normalizations -> concise Standard Hindi / normalized phrasing.
_HINDI_PHRASE_RULES: tuple[tuple[str, str], ...] = tuple(
    (unicodedata.normalize("NFC", src), unicodedata.normalize("NFC", dst))
    for src, dst in (
        ("बिजली बंद करो", "आपातकालीन चेतावनी (बिजली बंद करें)"),
        ("तेल लीक हो रहा है", "तेल लीक हो रहा है"),
        ("तेल टपक रहा है", "तेल लीक हो रहा है"),
        ("धुआं निकल रहा है", "धुआं निकल रहा है"),
        ("धुआँ निकल रहा है", "धुआं निकल रहा है"),
        ("बहुत गरम है", "अत्यधिक तापमान"),
        ("तापमान बढ़ गया", "अत्यधिक तापमान"),
        ("काम पूरा हो गया", "कार्य पूर्ण हो गया"),
        ("काम हो गया", "कार्य पूर्ण हो गया"),
        ("खतरा है", "आपातकालीन चेतावनी"),
    )
)

_TOKEN_BOUNDARY_PREFIX = r"(?<!\w)"
_TOKEN_BOUNDARY_SUFFIX = r"(?=[\s,.;:!?।|)\]]|$)"

_TEMP_CELSIUS_RE = re.compile(
    r"(-?\d+(?:\.\d+)?)\s*(?:°\s*c\b|c\b|celsius\b|সেলসিয়াস|ডিগ্রি|deg(?:ree)?s?|डिग्री|सेल्सियस)",
    re.IGNORECASE,
)
_TEMP_PREFIX_RE = re.compile(
    r"(?:temperature|temp|তাপমাত্রা|তাপ|तापमान)\s*[:=\-]?\s*(-?\d+(?:\.\d+)?)",
    re.IGNORECASE,
)
_TEMP_FAHRENHEIT_RE = re.compile(
    r"(-?\d+(?:\.\d+)?)\s*(?:°\s*f\b|fahrenheit\b)",
    re.IGNORECASE,
)

_OIL_LEAK_RE = re.compile(
    unicodedata.normalize(
        "NFC",
        r"(?:তেল\s*(?:লিক|চুঁই|গড়াই|পড়|ঝর)|तेल\s*(?:लीक|टपक|बह)|oil\s*leak|leaking\s*oil)",
    ),
    re.IGNORECASE,
)
_SMOKE_RE = re.compile(
    unicodedata.normalize("NFC", r"(?:ধোঁয়া|ধোঁয়া|धुआं|धुआँ|smoke|fumes)"),
    re.IGNORECASE,
)
_WORK_DONE_RE = re.compile(
    unicodedata.normalize(
        "NFC",
        r"(?:কাজ\s*(?:সম্পন্ন(?:\s*হয়েছে)?|হই\s*গেছে|হয়ে\s*গেছে)|সারা\s*হই\s*গেছে|"
        r"कार्य\s*पूर्ण|काम\s*(?:पूरा\s*)?हो\s*गया|work\s*completed|task\s*(?:completed|done))",
    ),
    re.IGNORECASE,
)
_WORK_NEGATED_RE = re.compile(
    unicodedata.normalize(
        "NFC",
        r"(?:কাজ\s*(?:হয়নি|হয়\s*নাই|শেষ\s*হয়নি|সম্পন্ন\s*হয়নি|হয়েছে\s*না)|काम\s*(?:नहीं|अधूरा)|work\s*not\s*(?:completed|done))",
    ),
    re.IGNORECASE,
)
_HIGH_TEMP_RE = re.compile(
    unicodedata.normalize(
        "NFC",
        r"(?:অতিরিক্ত\s*তাপমাত্রা(?!\s*না)|গরম\s*হইছে|তাপ\s*বাড়ি|বেশি\s*গরম|अत्यधिक\s*तापमान|"
        r"बहुत\s*गरम|तापमान\s*बढ़|overheat|excessive\s*heat|high\s*temp)",
    ),
    re.IGNORECASE,
)
_EMERGENCY_RE = re.compile(
    unicodedata.normalize(
        "NFC",
        r"(?:জরুরি\s*সতর্কতা|কারেন্ট\s*(?:কাটো|বন্ধ)|বিপদ\s*আছে|ত্রুটি\s*রয়েছে|"
        r"आपातकालीन\s*चेतावनी|बिजली\s*बंद|खतरा\s*है|cut\s*power|shut\s*(?:off|down)\s*power|emergency|danger|critical)",
    ),
    re.IGNORECASE,
)
_SAFE_OK_RE = re.compile(
    unicodedata.normalize(
        "NFC",
        r"(?:কোনো\s*ত্রুটি\s*নেই|ঠিক\s*আছে|নিরাপদ|कोई\s*समस्या\s*नहीं|सब\s*ठीक|normal|safe|all\s*clear)",
    ),
    re.IGNORECASE,
)


@dataclass(frozen=True)
class DialectMatch:
    """Single matched regional phrase or word mapped to standard form."""

    source_term: str
    standard_term: str


@dataclass(frozen=True)
class InspectionSignals:
    """Structured frontline inspection signals extracted from decoded text."""

    detected_temperature_celsius: float | None
    oil_leak_detected: bool
    smoke_detected: bool
    work_completed: bool
    urgency: UrgencyLevel


@dataclass(frozen=True)
class DialectDecodeResult:
    """Full deterministic output of the Regional Dialect & Local Language Decoder."""

    language_profile: LanguageProfile
    detected_dialect: str
    original_text: str
    normalized_standard_text: str
    english_summary: str
    matched_dialect_terms: tuple[DialectMatch, ...]
    signals: InspectionSignals


def normalize_indic_digits(text: str) -> str:
    """Convert Bengali (০-৯) and Devanagari (०-९) numerals to ASCII 0-9."""
    return text.translate(_DIGIT_TRANSLATION)


def _apply_rules(
    text: str,
    rules: tuple[tuple[str, str], ...],
    matches: list[DialectMatch],
    seen_pairs: set[tuple[str, str]],
) -> str:
    updated = text
    for source_term, standard_term in rules:
        pattern = re.compile(
            _TOKEN_BOUNDARY_PREFIX + re.escape(source_term) + _TOKEN_BOUNDARY_SUFFIX
        )
        if pattern.search(updated):
            updated = pattern.sub(standard_term, updated)
            pair = (source_term, standard_term)
            if pair not in seen_pairs:
                seen_pairs.add(pair)
                matches.append(
                    DialectMatch(source_term=source_term, standard_term=standard_term)
                )
    return updated


def _extract_temperature_celsius(normalized_text: str) -> float | None:
    match_c = _TEMP_CELSIUS_RE.search(normalized_text)
    if match_c:
        value = float(match_c.group(1))
        if -100.0 <= value <= 1000.0:
            return round(value, 2)

    match_f = _TEMP_FAHRENHEIT_RE.search(normalized_text)
    if match_f:
        fahrenheit = float(match_f.group(1))
        celsius = (fahrenheit - 32.0) * 5.0 / 9.0
        if -100.0 <= celsius <= 1000.0:
            return round(celsius, 2)

    match_prefix = _TEMP_PREFIX_RE.search(normalized_text)
    if match_prefix:
        value = float(match_prefix.group(1))
        if -100.0 <= value <= 1000.0:
            return round(value, 2)

    return None


def _extract_signals(normalized_text: str) -> InspectionSignals:
    temp_c = _extract_temperature_celsius(normalized_text)
    oil_leak = bool(_OIL_LEAK_RE.search(normalized_text))
    smoke = bool(_SMOKE_RE.search(normalized_text))
    work_done = bool(_WORK_DONE_RE.search(normalized_text)) and not bool(
        _WORK_NEGATED_RE.search(normalized_text)
    )
    high_temp = bool(_HIGH_TEMP_RE.search(normalized_text)) or (
        temp_c is not None and temp_c >= 75.0
    )
    emergency = bool(_EMERGENCY_RE.search(normalized_text))

    urgency: UrgencyLevel = "normal"
    if smoke or emergency or (temp_c is not None and temp_c >= 80.0):
        urgency = "critical"
    elif oil_leak or high_temp or (temp_c is not None and temp_c >= 60.0):
        urgency = "warning"

    return InspectionSignals(
        detected_temperature_celsius=temp_c,
        oil_leak_detected=oil_leak,
        smoke_detected=smoke,
        work_completed=work_done,
        urgency=urgency,
    )


def _detect_subject_hints(normalized_text: str) -> list[str]:
    hints: list[str] = []
    if re.search(r"(?:ট্রান্সফরমার|ट्रांसफार्मर|transformer)", normalized_text, re.IGNORECASE):
        hints.append("transformer")
    if re.search(r"(?:মেশিন|मशीन|machine)", normalized_text, re.IGNORECASE):
        hints.append("machine")
    if re.search(r"(?:ভালভ|বাল্ব|वाल्व|valve)", normalized_text, re.IGNORECASE):
        hints.append("valve")
    if re.search(r"(?:বিদ্যুৎ|কারেন্ট|बिजली|power|line)", normalized_text, re.IGNORECASE):
        hints.append("power line")
    return hints


def _build_english_summary(
    *,
    profile: LanguageProfile,
    normalized_text: str,
    signals: InspectionSignals,
) -> str:
    clauses: list[str] = []
    subjects = _detect_subject_hints(normalized_text)
    if subjects:
        clauses.append(f"Asset referenced: {', '.join(subjects)}")

    if signals.detected_temperature_celsius is not None:
        clauses.append(
            f"Recorded temperature: {signals.detected_temperature_celsius:g} °C"
        )
    if _HIGH_TEMP_RE.search(normalized_text):
        clauses.append("Excessive temperature / overheating reported")
    if signals.oil_leak_detected:
        clauses.append("Oil leak detected")
    if signals.smoke_detected:
        clauses.append("Smoke emission observed")
    if _EMERGENCY_RE.search(normalized_text):
        clauses.append("Immediate hazard alert / power cutoff requested")
    if signals.work_completed:
        clauses.append("Maintenance task reported completed")
    elif _WORK_NEGATED_RE.search(normalized_text):
        clauses.append("Work reported incomplete")
    if _SAFE_OK_RE.search(normalized_text) and not clauses:
        clauses.append("Equipment status reported normal with no faults")

    if not clauses:
        if profile == "en-IN":
            return f"Field note [{signals.urgency.upper()}]: {normalized_text}"
        return (
            f"Normalized inspection statement [{signals.urgency.upper()}]: "
            f"{normalized_text}"
        )

    prefix = f"[{signals.urgency.upper()}] "
    return prefix + "; ".join(clauses) + "."


def decode_regional_dialect(
    *,
    text: str,
    language_profile: LanguageProfile = "bn-rarh",
) -> DialectDecodeResult:
    """Decode Purulia/Bankura Rarh Bengali, Standard Bengali, Hindi, or English offline."""
    nfc_text = unicodedata.normalize("NFC", text).strip()
    digit_normalized = normalize_indic_digits(nfc_text)

    matches: list[DialectMatch] = []
    seen_pairs: set[tuple[str, str]] = set()
    normalized = digit_normalized

    rarh_detected = False
    if language_profile in ("bn-rarh", "bn-IN"):
        normalized = _apply_rules(normalized, _RARH_PHRASE_RULES, matches, seen_pairs)
        normalized = _apply_rules(normalized, _RARH_WORD_RULES, matches, seen_pairs)
        rarh_detected = bool(matches)
    elif language_profile == "hi-IN":
        normalized = _apply_rules(normalized, _HINDI_PHRASE_RULES, matches, seen_pairs)

    normalized = re.sub(r"\s{2,}", " ", normalized).strip()
    signals = _extract_signals(normalized)

    detected_dialect = PROFILE_LABELS[language_profile]
    if language_profile == "bn-IN" and rarh_detected:
        detected_dialect = (
            "Purulia / Bankura Rarh Bengali features normalized into Standard Bengali (bn-IN)"
        )

    english_summary = _build_english_summary(
        profile=language_profile,
        normalized_text=normalized,
        signals=signals,
    )

    return DialectDecodeResult(
        language_profile=language_profile,
        detected_dialect=detected_dialect,
        original_text=nfc_text,
        normalized_standard_text=normalized,
        english_summary=english_summary,
        matched_dialect_terms=tuple(matches),
        signals=signals,
    )
