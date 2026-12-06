"""Editable metadata that is not stored in the workbook.

Everything here is presentation or interpretation (grouping, colour direction,
caveats). The numbers always come from the Excel file.
"""

# Where each survey round sits on the time axis. "2008-09" and "2025-26" are
# placed at the midpoint of their label so that spacing between rounds is honest.
ROUND_T = {
    "1989": 1989.0,
    "1993": 1993.0,
    "1998": 1998.0,
    "2003": 2003.0,
    "2008-09": 2008.5,
    "2014": 2014.0,
    "2022": 2022.0,
    "2025-26": 2025.5,
}

# Former provinces (colour-blind-friendly categorical palette).
PROVINCE_COLORS = {
    "Coast": "#0072B2",
    "North Eastern": "#E69F00",
    "Eastern": "#009E73",
    "Central": "#CC79A7",
    "Rift Valley": "#D55E00",
    "Western": "#56B4E9",
    "Nyanza": "#7A5195",
    "Nairobi": "#8C6D31",
}

# Sidebar grouping: (theme title, [indicator numbers]).
THEMES = [
    ("Fertility and family planning", [1, 2, 9, 18]),
    ("Maternal and newborn care", [4, 5, 6, 13]),
    ("Child survival", [3, 10, 11, 12]),
    ("Child health and nutrition", [7, 8, 14, 15, 16, 17]),
    ("Education, media and empowerment", [19, 20, 28]),
    ("Water, wealth and services", [21, 22, 23, 24, 26]),
    ("Women's health", [25, 27]),
]

# +1 = higher is better, -1 = lower is better, 0 = no clear direction.
# Drives the map colour ramp and the green/orange change badge only.
POLARITY = {
    1: 0, 2: 1, 3: -1, 4: 1, 5: 1, 6: 1, 7: 1, 8: -1, 9: -1, 10: -1,
    11: -1, 12: -1, 13: 0, 14: -1, 15: -1, 16: -1, 17: 1, 18: 0, 19: 0,
    20: -1, 21: 1, 22: 1, 23: -1, 24: 1, 25: -1, 26: 1, 27: 1, 28: 1,
}

# Indicator-specific caveats, taken from the workbook's Notes sheet.
NOTES = {
    1: ["1989 refers to births in 1986-88.",
        "Western Province could not be read from the 1989 scan, so it has no 1989 value."],
    2: ["1993 values were entered by hand from a scan.",
        "Nairobi could not be read from the 1989 scan, so it has no 1989 value."],
    3: ["2014 values exist only by region (former provinces), so every county shares its region's figure.",
        "The 2022 county figure is a 10-year rate.",
        "Three 1998 values (Nyanza, Western, Rift Valley) were read from a figure.",
        "The 2025-26 survey has no county table."],
    4: ["The reference period for births varies by survey (2 to 5 years before the survey)."],
    5: ["Skilled provider means doctor or nurse/midwife, plus clinical officer in 2022 and 2025-26.",
        "The reference period for births varies by survey (2 to 5 years before the survey)."],
    6: ["1993 facility delivery combines public, mission and private facilities."],
    7: ["All basic vaccines, children 12-23 months. 1993 provincial values come from OCR-corrected scans.",
        "The 2025-26 Mini DHS has no county table."],
    8: ["The 2025-26 Mini DHS has no county table."],
    10: ["The 2022 county figure is a 10-year rate and rests on few cases, so sampling error is wide."],
    11: ["The 2022 county figure is a 10-year rate and rests on few cases, so sampling error is wide."],
    12: ["The 2022 county figure is a 10-year rate and rests on few cases, so sampling error is wide."],
    14: ["1993 values for several provinces come from OCR-corrected scans.",
         "The 2025-26 Mini DHS has no county table."],
    15: ["The 2025-26 Mini DHS has no county table."],
    16: ["The 2025-26 Mini DHS has no county table."],
    17: ["The 2025-26 Mini DHS has no county table."],
    18: ["Question wording differs between rounds: 1993 counts specific programmes in the last 6 months; "
         "1998 counts radio with or without TV."],
    20: ["The 2025-26 Mini DHS has no education-of-women table."],
    21: ["County-level data exist only for 2022 and 2025-26. Earlier reports give national and urban/rural tables only."],
    22: ["County-level data exist only for 2022 and 2025-26. Earlier reports give national and urban/rural tables only."],
    24: ["2003 counts births in the last 5 years."],
    25: ["2014 values are 100 minus the 'none' category.",
         "Only available for 2014 and 2022."],
    26: ["Not strictly comparable across rounds: 2014 covers women 15-49, while 2022 and 2025-26 cover the household population.",
         "2014 values are 100 minus the 'none' category."],
    27: ["Only available for 2014, 2022 and 2025-26."],
    28: ["Currently married women 15-49. The 2025-26 Mini DHS has no table."],
}

GENERAL_NOTES = [
    "Yellow cells in the workbook (open markers on the chart) are provincial figures, or 2014 regional figures, "
    "repeated for every county in that province. Only 2014 onwards has genuine county estimates for most indicators.",
    "North Eastern Province was not surveyed in 1989, 1993 and 1998.",
    "1993 and 1998 provincial figures exclude North Eastern and some northern districts (Isiolo, Marsabit, Samburu, "
    "Turkana), so Eastern and Rift Valley values do not cover all their counties.",
    "County sample sizes are small, especially for vaccination, teenage motherhood and mortality, so county values "
    "carry wide sampling errors. Brackets and parentheses used in the source reports are not shown.",
    "The 1989, 1993 and 1998 reports are OCR scans; garbled rows were read manually.",
]
