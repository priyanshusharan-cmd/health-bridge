import type { Site } from '../../../lib/site';
import type { DocumentText } from './types';

export function terms(site: Site): DocumentText {
  const us = site.operator === 'HealthBridge' ? 'HealthBridge' : `${site.operator}, which runs HealthBridge`;
  return {
    title: 'Terms and Conditions',
    intro: `These terms are an agreement between you and ${us}. They apply to patients, clinics and clinic staff.`,
    summary: [
      `HealthBridge is software for clinics and their patients. It is not an emergency service. In an emergency, call ${site.emergency_number}.`,
      'Medical decisions are made by your clinician, never by the software.',
      'Your information stays yours. You can download it or delete your account from Settings.',
      'Payments are made to your clinic, not to HealthBridge.',
    ],
    sections: [
      {
        id: 'agreement',
        title: 'Agreeing to these terms',
        body: [
          'You accept these terms when you create an account. If you do not agree with them, please do not use HealthBridge.',
          'If you create an account for a clinic, you confirm that you may enter into this agreement on its behalf. “You” then includes the clinic and the staff it invites.',
          'The [Privacy Policy](/privacy) explains how personal data is handled and forms part of this agreement.',
        ],
      },
      {
        id: 'service',
        title: 'What HealthBridge provides',
        body: [
          'HealthBridge helps patients and clinics prepare for visits, keep records, manage the clinic’s queue, write visit notes and prescriptions, handle laboratory orders, issue invoices and exchange messages.',
          'HealthBridge does not provide medical advice, diagnosis or treatment, and it is not a hospital, clinic or pharmacy. Care is provided by the clinic you choose, which is responsible for it.',
          `Messages and forms are not monitored in real time. Do not use HealthBridge for urgent problems. Call ${site.emergency_number} or go to the nearest hospital.`,
        ],
      },
      {
        id: 'accounts',
        title: 'Your account',
        body: [
          'You must be at least 18 years old to hold an account. A clinic may register a child as its patient, in which case a parent or guardian deals with the clinic on the child’s behalf.',
          'You agree to:',
          [
            'give accurate information and keep it up to date;',
            'keep your password, one-time codes and recovery codes to yourself;',
            'use only your own account, and sign out on shared computers;',
            'tell us or your clinic promptly if you think someone else has used your account.',
          ],
          'Accounts are signed out after a period of inactivity, and clinics can require two-step sign-in for their staff.',
        ],
      },
      {
        id: 'patients',
        title: 'If you are a patient',
        body: [
          'What you add is shared with the doctors on your care team and with clinic staff who need it for their work. The [Privacy Policy](/privacy#access) lists who can see what.',
          'Please add only information about yourself, and check that uploaded documents are readable and belong to you.',
          'Do not start, stop or change a treatment based only on something you read in HealthBridge. Ask your clinician when an instruction is unclear.',
        ],
      },
      {
        id: 'clinics',
        title: 'If you work at a clinic',
        body: [
          'The clinic is responsible for:',
          [
            'holding the registrations, licences and qualifications its work requires, and entering them correctly;',
            'every clinical decision, note, prescription, result and instruction its staff record;',
            'giving access only to people who need it, and removing access when someone leaves;',
            'having a lawful basis, including consent where it is needed, for the patient information it enters;',
            'keeping medical and financial records for as long as the law requires.',
          ],
          'Clinic registration numbers and professional qualifications are supplied by the clinic. We do not verify them.',
        ],
      },
      {
        id: 'safety-checks',
        title: 'Limits of the built-in checks',
        body: [
          'HealthBridge can point out possible problems, such as a prescribed medicine that matches a recorded allergy. This check compares medicine names. It does not cover drug interactions, doses, pregnancy, age or other conditions, and it can miss a match.',
          'Text read from scans can contain errors. Briefs quote the information on record and may be incomplete if a document is missing or unclear.',
          'These features support a clinician’s judgement and do not replace it. The original document is always available for checking.',
        ],
      },
      {
        id: 'bookings-payments',
        title: 'Appointments and payments',
        body: [
          'Appointments are made with the clinic, which may need to change or cancel them. Waiting times and tokens are estimates.',
          'The clinic sets its fees, issues invoices and receives payments. HealthBridge records payments but does not collect them. For a refund or a question about a charge, contact the clinic.',
        ],
      },
      {
        id: 'acceptable-use',
        title: 'Acceptable use',
        body: [
          'You may not:',
          [
            'open, copy or share information about another person without permission;',
            'pretend to be someone else, or give false medical or professional details;',
            'upload harmful files, or content that is unlawful or abusive;',
            'try to break, overload or bypass the security of the service;',
            'copy the service or resell access to it without our written agreement.',
          ],
          'If you find a security problem, please report it through the [Contact page](/contact) and give us time to fix it before telling others.',
        ],
      },
      {
        id: 'demo',
        title: 'The demo clinic',
        body: [
          'The demo clinic uses shared accounts and sample patients. Anyone can see what is entered there, and it is cleared regularly. Never enter real patient information in the demo.',
        ],
      },
      {
        id: 'your-content',
        title: 'Your information and our software',
        body: [
          'You keep all rights to the information you add. You allow us to store and process it only to provide the service, as described in the Privacy Policy.',
          `The HealthBridge software, name and design belong to ${site.operator} or its licensors.`,
        ],
      },
      {
        id: 'availability',
        title: 'Availability and changes',
        body: [
          'We work to keep HealthBridge available and accurate, but we cannot promise that it will never be interrupted or free of errors. Clinics should keep a way to work when the service is unavailable.',
          'We may improve, change or withdraw features. If a change to these terms affects your rights, we will tell you in the app or by email before it takes effect.',
        ],
      },
      {
        id: 'ending',
        title: 'Closing an account',
        body: [
          'You can delete your account at any time in Settings. The Privacy Policy explains [what is deleted and what the clinic keeps](/privacy#retention).',
          'We may suspend an account that breaks these terms or puts other people’s information at risk. A clinic can remove its own staff at any time.',
        ],
      },
      {
        id: 'liability',
        title: 'Our responsibility to you',
        body: [
          'We are responsible for running the software with reasonable care. We are not responsible for medical care, for decisions made by clinics or patients, or for information that other users enter.',
          'To the extent the law allows, we are not liable for indirect losses, or for losses that we could not reasonably have foreseen.',
          'Nothing in these terms limits a right or a liability that cannot be limited by law, including your rights as a consumer.',
        ],
      },
      {
        id: 'law',
        title: 'Law and disputes',
        body: [
          'These terms are governed by the laws of India, and disputes are subject to the courts of India. Please [contact us](/contact) first, so that we can try to resolve the problem with you.',
        ],
      },
    ],
  };
}
