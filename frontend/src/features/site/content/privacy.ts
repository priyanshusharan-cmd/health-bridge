import type { Site } from '../../../lib/site';
import type { DocumentText } from './types';

export function privacy(site: Site): DocumentText {
  const officer = site.contact.grievance_officer;
  return {
    title: 'Privacy Policy',
    intro: `This policy explains what personal data HealthBridge holds, why it is needed, who can see it and the choices you have. In this policy, “we” means ${site.operator}.`,
    summary: [
      'Health information is visible only to you and to the people at your clinic who need it for your care.',
      'You can see which staff members opened your record, and when.',
      'We do not sell personal data, show advertising or use tracking cookies.',
      'You can download your data or delete your account from Settings at any time.',
    ],
    sections: [
      {
        id: 'responsibility',
        title: 'Who is responsible for your data',
        body: [
          `${site.operator} is responsible for account data: your name, email, password and the security information that protects your account.`,
          'Your clinic is responsible for the medical and billing records it creates about you. We store and process those records on the clinic’s behalf. For questions about their content, please contact the clinic first.',
        ],
      },
      {
        id: 'collected',
        title: 'What we collect',
        body: [
          'We hold only what is needed to run the service:',
          [
            'Account details: name, email, phone number, date of birth, sex, preferred language, and the address and emergency contact if you or your clinic add them.',
            'Health information: visit details, medicines, allergies, readings, uploaded records, visit notes, prescriptions, laboratory results, instructions and messages.',
            'Clinic and billing information: appointments, queue tokens, invoices and payments recorded by the clinic. We do not hold card or bank account numbers.',
            'Staff details: role, department, specialty and working hours.',
            'Security information: the time, IP address and browser of each sign-in, and a log of which staff opened a patient’s record.',
          ],
          'Most of this comes from you or your clinic. Passwords are stored only as a one-way hash, so we cannot read them.',
        ],
      },
      {
        id: 'purposes',
        title: 'Why we use it',
        body: [
          [
            'To provide the service you or your clinic asked for: preparing visits, keeping records, booking, billing and messaging.',
            'To confirm that you are the person signing in, and to protect accounts against misuse.',
            'To send service messages, such as one-time codes, invitations and security notices.',
            'To meet legal obligations, for example when a court or authority lawfully requires information.',
          ],
          'We rely on your consent, on your clinic’s need to provide care, and on our legal obligations. We do not use personal data for advertising, and we do not sell it.',
        ],
      },
      {
        id: 'access',
        title: 'Who can see your information',
        body: [
          'Access depends on each person’s role at the clinic:',
          [
            'Doctors see the full record of patients on their own care list.',
            'Nurses see visit details, medicines, allergies and readings. They do not see uploaded records, visit notes or bills.',
            'Front desk staff see contact details, appointments, the reason given at check-in, and bills, which name the tests ordered. They cannot open medical records.',
            'Laboratory staff see the tests ordered and the details needed to process a sample.',
            'Administrators manage staff, prices and reports, and see the same information as the front desk. They cannot open medical records.',
          ],
          'Settings shows patients a list of staff who opened their information. A doctor’s working notes are visible only to doctors on the care team and are not included in a patient’s download.',
        ],
      },
      {
        id: 'sharing',
        title: 'Service providers',
        body: [
          'We use hosting, database and email delivery providers to run the service. They may process data only on our instructions. Email messages contain one-time codes, links and notices, and do not contain medical details.',
          site.uses_ai_model
            ? 'To prepare a visit brief, this installation sends text from the patient’s records to a language model chosen by the operator. The model only selects passages to quote. Every quote is checked against the original record before it is shown.'
            : 'Visit briefs are prepared on our own server. Record text is not sent to any outside artificial intelligence service.',
          'We share data with authorities only when the law requires it. Our providers may store data outside your state or country, subject to the safeguards the law requires.',
        ],
      },
      {
        id: 'cookies',
        title: 'Cookies and storage on your device',
        body: [
          'HealthBridge uses only what it needs to work:',
          [
            `A sign-in cookie, which lasts up to ${site.session_hours} hours.`,
            'A short-lived cookie while you enter a one-time code, which lasts 10 minutes.',
            'A “remember this device” cookie, set only if you ask for it, which lasts 30 days.',
            'Your light or dark theme choice, saved in your browser.',
          ],
          'There are no advertising, analytics or third-party cookies.',
        ],
      },
      {
        id: 'retention',
        title: 'How long we keep it',
        body: [
          [
            'Account and health information: until you delete it or close your account.',
            `Sign-in sessions: up to ${site.session_hours} hours. One-time codes: 10 minutes. Notifications: 120 days.`,
            'Signed visit notes, laboratory results, invoices and the record-access log: kept by the clinic for as long as the law requires, even after you close your account.',
          ],
          'When a patient closes an account, the login, contact details, visit details, uploaded records, readings, messages and appointments are deleted. If a clinic must keep visit notes or invoices, your name, date of birth and hospital number stay with them. Backup copies are removed as backups expire.',
        ],
      },
      {
        id: 'security',
        title: 'How we protect it',
        body: [
          'Safeguards include encrypted connections, one-time codes for new devices, two-step sign-in, automatic sign-out, role-based access, limits on repeated attempts and a log of record access.',
          'No system is completely secure. If a breach affects your personal data, we will inform you and the authorities as the law requires.',
        ],
      },
      {
        id: 'rights',
        title: 'Your choices and rights',
        body: [
          'You can use these at any time in Settings:',
          [
            'See and correct your details.',
            'Download a copy of your record.',
            'See which doctors can open your record, and remove any of them.',
            'See who opened your record and which devices are signed in.',
            'Delete your account.',
          ],
          'Applicable law, including India’s Digital Personal Data Protection Act, 2023, may give you further rights, such as withdrawing consent, asking how your data is used, and naming someone to act for you. To use them, [contact us](/contact) or your clinic. We may need to confirm your identity first.',
        ],
      },
      {
        id: 'children',
        title: 'Children',
        body: [
          'Accounts are for people aged 18 and over. When a clinic registers a child as a patient, the clinic is responsible for obtaining any permission it needs from a parent or guardian. We do not track children or show them advertising.',
        ],
      },
      {
        id: 'complaints',
        title: 'Questions and complaints',
        body: [
          officer
            ? `Privacy questions and complaints are handled by ${officer}. Contact details are on the [Contact page](/contact).`
            : 'Send privacy questions and complaints through the [Contact page](/contact).',
          'If you are not satisfied with our answer, you may complain to the Data Protection Board of India or the authority responsible where you live.',
        ],
      },
      {
        id: 'changes',
        title: 'Changes to this policy',
        body: [
          'The date at the top shows when this policy last changed. We will tell you in the app or by email before an important change takes effect.',
        ],
      },
    ],
  };
}
