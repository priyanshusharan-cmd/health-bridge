import type { Site } from '../../../lib/site';

export interface Question {
  q: string;
  a: string[];
}

export interface Topic {
  id: string;
  title: string;
  questions: Question[];
}

export function help(site: Site): Topic[] {
  return [
    {
      id: 'patients',
      title: 'For patients',
      questions: [
        {
          q: 'How do I join my clinic?',
          a: [
            'Open the invitation link your doctor or the front desk sent you, then create an account with the same email address. If the clinic has already registered you, the link opens your existing record.',
            'No link yet? Create an account, then give your email address to the front desk.',
          ],
        },
        {
          q: 'How do I book, change or cancel an appointment?',
          a: [
            'Open Appointments, choose a doctor and pick a free time. To change a booking, cancel it and choose another time. You can do this until the visit starts.',
          ],
        },
        {
          q: 'What should I do before a visit?',
          a: [
            'Fill in Visit details with the reason for your visit in your own words, and list your medicines and allergies under Health. Add reports or prescriptions under Records. Your doctor sees all of this before you meet.',
          ],
        },
        {
          q: 'Which files can I upload?',
          a: [
            'PDF, PNG, JPG and plain text files up to 15 MB. PDFs can have up to 20 pages. A clear photo of a paper report is fine.',
          ],
        },
        {
          q: 'Can I get instructions in my own language?',
          a: [
            'Yes. Choose your preferred language in Settings. Your clinician writes and checks the translation, so not every instruction may have one.',
          ],
        },
        {
          q: 'How do I pay a bill?',
          a: [
            'Pay at the clinic’s front desk by cash, UPI or card. The payment and receipt number then appear under Bills, where you can print the invoice. Online payment is not available.',
          ],
        },
        {
          q: 'Who can see my information?',
          a: [
            'Only people at your clinic who need it for their work. Settings lists every staff member who opened your record. The [Privacy Policy](/privacy#access) explains what each role can see.',
          ],
        },
      ],
    },
    {
      id: 'signing-in',
      title: 'Signing in and security',
      questions: [
        {
          q: 'I did not receive my code',
          a: [
            'Check your spam folder and that the email address is correct. You can request another code after 30 seconds. Only the newest code works, for 10 minutes.',
          ],
        },
        {
          q: 'I forgot my password',
          a: [
            'Choose “Forgot your password?” on the [sign-in page](/signin). We will email you a code to set a new one.',
          ],
        },
        {
          q: 'How do I turn on two-step sign-in?',
          a: [
            'Open Settings, find Two-step sign-in and scan the QR code with an authenticator app. Save the recovery codes in a safe place.',
          ],
        },
        {
          q: 'I lost the phone I use for two-step sign-in',
          a: [
            'On the code screen choose “I do not have my phone” and enter a recovery code. If you work at a clinic and have no recovery codes, your administrator can remove two-step sign-in from your account so that you can set it up again.',
          ],
        },
        {
          q: 'I see a device or sign-in I do not recognise',
          a: [
            'Open Settings, sign out the other devices and change your password. Then tell your clinic or [contact us](/contact).',
          ],
        },
      ],
    },
    {
      id: 'clinics',
      title: 'For clinics and staff',
      questions: [
        {
          q: 'How do I set up my clinic?',
          a: [
            'Create an account and choose “I run a clinic”. Add your address, phone and registration number under Clinic details, set your fees and tests under Prices, then invite your team under Staff.',
          ],
        },
        {
          q: 'What can each staff role do?',
          a: [
            'Doctors see patients on their own list, write notes, prescribe and order tests. Nurses record measurements. Front desk staff register patients, book, check in and take payments. Laboratory staff process samples and release results. Administrators manage staff, prices and reports.',
            'A doctor can also be an administrator.',
          ],
        },
        {
          q: 'How does a visit move through the clinic?',
          a: [
            'The front desk checks the patient in, which gives them a token and opens an invoice. A nurse can record measurements. The doctor starts the consultation, writes the note and signs it. The patient then sees the summary, and the front desk completes the payment.',
          ],
        },
        {
          q: 'Can I change a signed visit note?',
          a: [
            'No. Signed notes are final. Add an addendum, which is shown below the original with your name and the time.',
          ],
        },
        {
          q: 'How do I show tokens in the waiting room?',
          a: [
            'Open Front desk and use the waiting-room screen link on a TV or tablet. It shows token numbers only, never names.',
          ],
        },
        {
          q: 'A staff member has left. What should I do?',
          a: [
            'Open Staff, choose the person and remove their access. They are signed out everywhere immediately. Notes and results they signed stay on record under their name.',
          ],
        },
      ],
    },
    {
      id: 'your-data',
      title: 'Your data',
      questions: [
        {
          q: 'How do I download my record?',
          a: [
            'Open Settings and choose Download my record. The file contains everything on your record that is shared with you.',
          ],
        },
        {
          q: 'How do I delete my account?',
          a: [
            'Open Settings and choose Delete my account. Clinics keep signed visit notes and invoices for as long as the law requires. The [Privacy Policy](/privacy#retention) has the details.',
          ],
        },
        {
          q: 'Something in my record is wrong',
          a: [
            'You can correct your own details, medicines and visit details yourself. For a visit note, result or bill, ask the clinic that created it.',
          ],
        },
      ],
    },
    {
      id: 'urgent',
      title: 'Urgent problems',
      questions: [
        {
          q: 'Can I use HealthBridge in an emergency?',
          a: [
            `No. Messages and forms are not monitored in real time. Call ${site.emergency_number} or go to the nearest hospital.`,
          ],
        },
      ],
    },
  ];
}
