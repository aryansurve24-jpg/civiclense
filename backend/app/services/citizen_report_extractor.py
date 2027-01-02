"""
Module 7 — Local Multilingual (English / Hindi / Marathi) Draft Extractor.

Converts a voice transcript or free-text note into an EDITABLE complaint draft.
Strictly NEVER auto-submits a report and requires ZERO external API keys.
"""

from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone

from app.schemas.citizen_actions import (
    CitizenReportDraftRequest,
    CitizenReportDraftResponse,
    CitizenSeverity,
)
from app.schemas.overview import IssueCategory

CATEGORY_KEYWORDS: dict[IssueCategory, tuple[str, ...]] = {
    "Drainage": (
        "drain", "drainage", "gutter", "sewer", "culvert", "waterlog", "waterlogging",
        "flood", "blocked drain", "nala", "nalla", "नाला", "नाली", "गटर", "जलभराव",
        "ड्रेनेज", "गटार", "पाणी साच", "पाणी", "तुंब",
    ),
    "Waste and sanitation": (
        "garbage", "waste", "trash", "bin", "dustbin", "dump", "dumping", "litter",
        "smell", "kachra", "kachara", "safai", "कचरा", "कूड़ा", "गंदगी", "कचराकुंडी",
        "डंपिंग", "कचऱ्या", "दुर्गंधी", "सफाई",
    ),
    "Roads and walkability": (
        "road", "pothole", "footpath", "pavement", "sidewalk", "kerb", "curb",
        "broken road", "rasta", "sadak", "gadda", "सड़क", "गड्ढा", "फुटपाथ",
        "रस्ता", "खड्डा", "खड्डे", "पादचारी", "तुटलेला",
    ),
    "Streetlights": (
        "streetlight", "street light", "lamp", "light", "pole", "dark", "bulb",
        "bijli", "andhera", "लाइट", "अंधेरा", "खंभा", "स्ट्रीटलाइट", "दिवा",
        "पथदिवा", "अंधार", "बल्ब", "बंद लाइट",
    ),
}

HIGH_SEVERITY_TERMS: tuple[str, ...] = (
    "overflow", "overflowing", "danger", "dangerous", "accident", "hazard",
    "blocked", "urgent", "emergency", "health", "collapse", "flood", "dark",
    "खतरा", "गंभीर", "बंद", "ओवरफ्लो", "धोका", "अपघात", "तात्काळ", "तुंबले",
)

LOW_SEVERITY_TERMS: tuple[str, ...] = (
    "minor", "small", "slight", "flicker", "mamuli", "छोटा", "कमी", "लहान",
)

ZONE_HINTS: dict[str, tuple[str, ...]] = {
    "North": ("north", "उत्तर", "uttar"),
    "South": ("south", "दक्षिण", "dakshin"),
    "East": ("east", "पूर्व", "purva"),
    "West": ("west", "पश्चिम", "pashchim"),
    "Central": ("central", "center", "centre", "market", "मध्य", "बाजार", "बाज़ार"),
}

LANDMARK_PATTERNS = (
    r"\b(?:near|outside|opposite|behind|beside|at)\s+([^.,;\n]{3,60})",
    r"(?:जवळ|समोर|मागे|पाशी)\s+([^.,;\n]{2,50})",
    r"(?:पास|सामने|पीछे|बाहर)\s+([^.,;\n]{2,50})",
    r"([^.,;\n]{2,40})\s+(?:जवळ|समोर|मागे|पास|के पास|के सामने|के पीछे)",
)

TITLE_BY_CATEGORY: dict[str, dict[IssueCategory, str]] = {
    "en": {
        "Drainage": "Draft: Drainage / waterlogging issue",
        "Waste and sanitation": "Draft: Waste / sanitation issue",
        "Roads and walkability": "Draft: Road / footpath issue",
        "Streetlights": "Draft: Streetlight outage / issue",
    },
    "hi": {
        "Drainage": "मसौदा: नाली / जलभराव समस्या",
        "Waste and sanitation": "मसौदा: कचरा / सफाई समस्या",
        "Roads and walkability": "मसौदा: सड़क / फुटपाथ समस्या",
        "Streetlights": "मसौदा: स्ट्रीटलाइट समस्या",
    },
    "mr": {
        "Drainage": "मसुदा: गटार / पाणी साचण्याची तक्रार",
        "Waste and sanitation": "मसुदा: कचरा / स्वच्छता तक्रार",
        "Roads and walkability": "मसुदा: रस्ता / फुटपाथ तक्रार",
        "Streetlights": "मसुदा: पथदिवा / लाईट तक्रार",
    },
}

REVIEW_NOTICE = (
    "Editable draft only — NOT submitted. Please confirm issue type, landmark, "
    "location, observed time, and description before submitting."
)


def _detect_category(text_lower: str) -> tuple[IssueCategory, bool]:
    scores: dict[IssueCategory, int] = {cat: 0 for cat in CATEGORY_KEYWORDS}
    for cat, words in CATEGORY_KEYWORDS.items():
        for w in words:
            if w in text_lower:
                scores[cat] += 1
    best_cat = max(scores, key=lambda k: scores[k])
    if scores[best_cat] == 0:
        return "Waste and sanitation", False
    return best_cat, True


def _detect_severity(text_lower: str) -> CitizenSeverity:
    if any(t in text_lower for t in HIGH_SEVERITY_TERMS):
        return "HIGH"
    if any(t in text_lower for t in LOW_SEVERITY_TERMS):
        return "LOW"
    return "MEDIUM"


def _detect_zone(text_lower: str) -> str | None:
    for zone, hints in ZONE_HINTS.items():
        if any(h in text_lower for h in hints):
            return zone
    return None


def _extract_landmark(text: str) -> str:
    for pat in LANDMARK_PATTERNS:
        m = re.search(pat, text, flags=re.IGNORECASE)
        if m:
            candidate = m.group(1).strip(" .,-:;")
            if len(candidate) >= 3:
                return candidate[:120]
    return ""


def _estimate_observed_at(text_lower: str) -> str:
    now = datetime.now(timezone.utc)
    if any(t in text_lower for t in ("yesterday", "कल", "काल")):
        now = now - timedelta(days=1)
    elif any(t in text_lower for t in ("morning", "सुबह", "सकाळी")):
        now = now.replace(hour=8, minute=30)
    elif any(t in text_lower for t in ("last night", "night", "रात", "रात्री")):
        now = (now - timedelta(hours=10))
    return now.strftime("%Y-%m-%dT%H:%M")


def extract_report_draft(payload: CitizenReportDraftRequest) -> CitizenReportDraftResponse:
    """Parse EN/HI/MR free text or voice transcript into an editable draft (zero auto-submit)."""
    text = payload.transcript.strip()
    text_lower = text.lower()
    category, matched_cat = _detect_category(text_lower)
    severity = _detect_severity(text_lower)
    zone = _detect_zone(text_lower)
    landmark = _extract_landmark(text)
    observed_at = _estimate_observed_at(text_lower)

    warnings: list[str] = []
    if not matched_cat:
        warnings.append(
            "Issue category could not be detected confidently — defaulted to Waste and sanitation. Please verify."
        )
    if not landmark:
        warnings.append(
            "No landmark detected — please enter or correct the exact street/landmark before submitting."
        )

    title_map = TITLE_BY_CATEGORY.get(payload.language, TITLE_BY_CATEGORY["en"])
    suggested_title = title_map[category]
    if landmark:
        suggested_title = f"{suggested_title} ({landmark[:45]})"

    return CitizenReportDraftResponse(
        language=payload.language,
        transcript=text,
        suggested_category=category,
        suggested_severity=severity,
        suggested_title=suggested_title[:120],
        suggested_landmark=landmark,
        suggested_zone_label=zone,
        suggested_observed_at=observed_at,
        suggested_description=text[:1000],
        extraction_method="local_multilingual_rules",
        auto_submitted=False,
        warnings=warnings,
        review_notice=REVIEW_NOTICE,
    )
