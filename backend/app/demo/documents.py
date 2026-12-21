"""Past reports and letters the demo patients brought with them, as (title, text)."""

from __future__ import annotations

from .people import ASHA, FARHAN, KABIR, LAKSHMI, NEHA
from .timeline import Timeline


def documents(t: Timeline) -> dict[str, list[tuple[str, str]]]:
    return {
        ASHA: [
            (
                'Follow-up visit note',
                f"""Greenleaf Clinic
Visit note — follow-up consultation
Date: {t.iso(14)}
Clinician: Dr. Meera Shah

Patient reports feeling tired over the past two weeks, worse in the afternoons. Breathless on climbing two flights of stairs. No chest pain. Appetite normal.
Patient is taking an over-the-counter iron tablet she started on her own about a month ago.
Complete blood count ordered. Patient will bring earlier reports to the next appointment.
Medication list was not reviewed at this visit.""",
            ),
            (
                'Complete blood count',
                f"""City Diagnostics
Laboratory report: Complete blood count (CBC)
Collected on: {t.slashed(10)}   Reported on: {t.slashed(10)}
Referred by: Dr. Meera Shah

Test                     Result     Units        Biological reference interval
Haemoglobin              10.8       g/dL         12.0 – 15.5
Total RBC count          4.1        million/µL   3.8 – 4.8
Haematocrit (PCV)        33.9       %            36 – 46
MCV                      78         fL           83 – 101
MCH                      26.3       pg           27 – 32
Total WBC count          7,200      /µL          4,000 – 10,000
Platelet count           2.6        lakh/µL      1.5 – 4.1

Verified by: Dr. S. Menon, MD (Pathology)""",
            ),
            (
                'Discharge summary',
                f"""City General Hospital
Inpatient discharge summary
Date of discharge: {t.spelled(70)}
Attending physician: Dr. K. Narayan

Admitted for observation after an episode of dehydration with vomiting. Treated with IV fluids for 24 hours. Symptoms resolved.
Allergies: No known drug allergies (NKDA) recorded on hospital chart.
Discharge medications: Oral rehydration solution as needed.
Advice: Follow up with primary care clinician in two weeks. Confirm all reported sensitivities and previous medication history at the next visit.""",
            ),
            (
                'Referral to general medicine',
                f"""Lakeside Health Centre
Referral letter
Date: {t.iso(18)}
To: General medicine, Greenleaf Clinic

Please see Ms. Asha Rao for persistent fatigue. Previous records should be available to the receiving clinician. Patient mentions a rash after an antibiotic course as a child; details not documented here.""",
            ),
        ],
        KABIR: [
            (
                'Discharge summary — cardiology',
                f"""Sunrise Multispeciality Hospital
Discharge summary
Date: {t.iso(20)}
Department: Cardiology

Admitted with chest discomfort on exertion. Treadmill test and echocardiogram performed. Started on atorvastatin 10 mg at night. Continue metformin 500 mg twice daily after food.
Allergies: None known.
Follow up with general physician in 2–3 weeks with fasting lipid profile and HbA1c.""",
            ),
        ],
        LAKSHMI: [
            (
                'X-ray report — right knee',
                f"""Prime Imaging Centre
Radiology report: X-ray right knee, AP and lateral views
Date: {t.iso(12)}

Findings: Joint space narrowing in the medial compartment. Small marginal osteophytes. No fracture.
Reported by: Dr. A. Fernandes, DMRD""",
            ),
        ],
        FARHAN: [
            (
                'Prescription',
                f"""Greenleaf Clinic
Prescription
Date: {t.iso(7)}
Patient: Farhan Qureshi

Rx
1. Tab. Pantoprazole 40 mg — 1-0-0 before breakfast — 14 days
2. Tab. Domperidone 10 mg — 1-0-1 before food — 7 days
Review after two weeks if symptoms persist.""",
            ),
        ],
        NEHA: [
            (
                'Thyroid profile',
                f"""Metro Labs
Laboratory report: Thyroid profile
Collected on: {t.iso(14)}

TSH            6.9    µIU/mL   0.4 – 4.2
Free T4        0.9    ng/dL    0.8 – 1.8
Verified by: Dr. R. Iyengar, MD""",
            ),
            (
                'Thyroid profile (earlier)',
                f"""Metro Labs
Laboratory report: Thyroid profile
Collected on: {t.iso(194)}

TSH            4.8    µIU/mL   0.4 – 4.2
Free T4        1.1    ng/dL    0.8 – 1.8
Verified by: Dr. R. Iyengar, MD""",
            ),
        ],
    }
