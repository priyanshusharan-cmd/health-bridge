# API reference

Every route, with who may call it. Paths start with `/api/v1`. [How the API works](api.md) explains signing in, errors and
live updates. This page is written from the code by `backend/tests/test_api_reference.py`.

“Signed in” routes also check that the record is the caller's own, or belongs to a patient or clinic they work with.

## System

| Route | Purpose | Who |
| --- | --- | --- |
| `GET /health` | Is the process running | Anyone |
| `GET /ready` | Are MongoDB and Redis reachable | Anyone |
| `GET /languages` | Languages care instructions can be written in | Anyone |

## Site

| Route | Purpose | Who |
| --- | --- | --- |
| `GET /site` | Operator, contact details and policy date | Anyone |
| `POST /contact` | Send the contact form | Anyone |

## Demo

| Route | Purpose | Who |
| --- | --- | --- |
| `GET /demo/roles` | Roles the demo can be opened as | Anyone |
| `POST /demo/session` | Sign in to the demo clinic as one role | Anyone |

## Signing in

| Route | Purpose | Who |
| --- | --- | --- |
| `GET /auth/options` | Whether sign-up and email codes are available | Anyone |
| `POST /auth/login` | Sign in with email and password | Anyone |
| `GET /auth/code` | The code step that is open in this browser | Anyone |
| `POST /auth/code` | Enter the one-time or authenticator code | Anyone |
| `POST /auth/code/resend` | Send a new code | Anyone |
| `POST /auth/forgot` | Ask for a code to choose a new password | Anyone |
| `POST /auth/reset` | Choose a new password | Anyone |
| `POST /auth/register` | Create a patient or clinic account | Anyone |
| `POST /auth/logout` | Sign out | Anyone |

## Account

| Route | Purpose | Who |
| --- | --- | --- |
| `GET /me` | The signed-in account | Signed in |
| `PATCH /me` | Change profile details | Signed in |
| `POST /me/password` | Change password and sign out other devices | Signed in |
| `GET /me/sessions` | Devices that are signed in | Signed in |
| `DELETE /me/sessions/{session_id}` | Sign out one device | Signed in |
| `POST /me/sessions/revoke-others` | Sign out all other devices | Signed in |
| `DELETE /me` | Delete the account | Signed in |
| `POST /auth/email` | Ask to change the sign-in email | Signed in |
| `POST /auth/email/confirm` | Confirm the new email with its code | Signed in |
| `GET /me/two-step` | Whether two-step sign-in is on | Signed in |
| `POST /me/two-step/begin` | Start setting up an authenticator app | Signed in |
| `POST /me/two-step/enable` | Turn on two-step sign-in | Signed in |
| `POST /me/two-step/recovery-codes` | Replace the recovery codes | Signed in |
| `POST /me/two-step/disable` | Turn off two-step sign-in | Signed in |

## Invitations

| Route | Purpose | Who |
| --- | --- | --- |
| `GET /invitations` | Invitations this doctor sent | Doctor |
| `POST /invitations` | Invite a patient by email | Doctor |
| `DELETE /invitations/{invitation_id}` | Cancel an invitation | Doctor |
| `GET /invitations/lookup/{token}` | What an invitation link is for | Anyone |
| `POST /invitations/accept` | Join with an invitation link | Signed in |

## Patients

| Route | Purpose | Who |
| --- | --- | --- |
| `GET /today` | The doctor’s day: queue, patients who need something, bookings | Doctor |
| `GET /patients` | Patients on the doctor’s care list | Doctor |
| `GET /patients/{patient_id}/overview` | A patient’s summary and visit progress | Signed in |
| `GET /patients/{patient_id}/activity` | What happened on this record | Signed in |
| `GET /patients/{patient_id}/access-log` | Who at the clinic opened this patient's information. Patients can see this for themselves | Signed in |
| `DELETE /patients/{patient_id}/care-team/{clinician_id}` | A patient ends a doctor's access to their record. Notes the doctor has signed stay with the clinic | Patient |
| `GET /patients/{patient_id}/export` | Download the whole record | Signed in |
| `GET /search` | Search patients, records and messages | Signed in |

## Health

| Route | Purpose | Who |
| --- | --- | --- |
| `GET /patients/{patient_id}/intake` | Visit details in the patient’s words | Signed in |
| `PUT /patients/{patient_id}/intake` | Write visit details | Signed in |
| `GET /patients/{patient_id}/medications` | List medications | Signed in |
| `POST /patients/{patient_id}/medications` | Add medication | Signed in |
| `PATCH /medications/{item_id}` | Update medication | Signed in |
| `POST /medications/{item_id}/verify` | Verify medication | Signed in |
| `DELETE /medications/{item_id}` | Delete medication | Signed in |
| `GET /patients/{patient_id}/allergies` | List allergies | Signed in |
| `POST /patients/{patient_id}/allergies` | Add allergy | Signed in |
| `POST /allergies/{item_id}/verify` | Verify allergy | Signed in |
| `DELETE /allergies/{item_id}` | Delete allergy | Signed in |
| `GET /patients/{patient_id}/vitals` | List readings | Signed in |
| `POST /patients/{patient_id}/vitals` | Add a reading | Signed in |
| `DELETE /vitals/{item_id}` | Delete a reading | Signed in |

## Records

| Route | Purpose | Who |
| --- | --- | --- |
| `GET /patients/{patient_id}/records` | List records | Signed in |
| `POST /patients/{patient_id}/records` | Upload record | Signed in |
| `GET /upload-jobs/{job_id}` | Progress of reading an uploaded file | Signed in |
| `POST /upload-jobs/{job_id}/dismiss` | Clear a failed upload | Signed in |
| `GET /records/{record_id}` | Read record | Signed in |
| `GET /records/{record_id}/file` | The original file, or its text | Signed in |
| `PATCH /records/{record_id}` | Correct a record’s details | Signed in |
| `POST /records/{record_id}/text` | Correct the text that was read | Signed in |
| `POST /records/{record_id}/remove` | Remove record | Signed in |

## Briefs

| Route | Purpose | Who |
| --- | --- | --- |
| `GET /patients/{patient_id}/brief` | The latest brief | Signed in |
| `GET /briefs/{brief_id}` | One brief, with its sources | Signed in |
| `POST /patients/{patient_id}/brief` | Prepare a new brief | Signed in |
| `POST /briefs/{brief_id}/review` | Approve or flag a brief | Signed in |

## Messages

| Route | Purpose | Who |
| --- | --- | --- |
| `GET /conversations` | Conversations of the signed-in person | Signed in |
| `GET /patients/{patient_id}/conversations` | Conversations with one patient | Signed in |
| `POST /patients/{patient_id}/conversations` | Start conversation | Signed in |
| `GET /conversations/{conversation_id}` | Read conversation | Signed in |
| `POST /conversations/{conversation_id}/messages` | Send message | Signed in |
| `POST /conversations/{conversation_id}/typing` | Show that someone is writing | Signed in |
| `POST /conversations/{conversation_id}/resolve` | Close a conversation | Signed in |
| `POST /conversations/{conversation_id}/reopen` | Reopen a conversation | Signed in |

## Care

| Route | Purpose | Who |
| --- | --- | --- |
| `GET /patients/{patient_id}/instructions` | List instructions | Signed in |
| `POST /patients/{patient_id}/instructions` | Write instructions, as a draft or published | Doctor |
| `POST /instructions/{instruction_id}/publish` | Send a draft to the patient | Doctor |
| `POST /instructions/{instruction_id}/withdraw` | Withdraw instructions, with a reason | Doctor |
| `POST /instructions/{instruction_id}/acknowledge` | Mark instructions as understood | Signed in |
| `GET /patients/{patient_id}/tasks` | List tasks | Signed in |
| `POST /patients/{patient_id}/tasks` | Add task | Doctor |
| `PATCH /tasks/{task_id}` | Mark a task as done or open | Signed in |
| `DELETE /tasks/{task_id}` | Delete task | Doctor |

## Schedule

| Route | Purpose | Who |
| --- | --- | --- |
| `GET /me/availability` | The doctor’s opening hours | Doctor |
| `PUT /me/availability` | Set opening hours | Doctor |
| `GET /doctors` | Doctors a person can be booked with: the clinic's own, or for a patient, those at clinics they are registered with | Signed in |
| `GET /clinicians/{clinician_id}/slots` | A doctor’s free times | Signed in |
| `GET /patients/{patient_id}/appointments` | A patient’s bookings | Signed in |
| `POST /patients/{patient_id}/appointments` | Book a visit | Signed in |
| `POST /appointments/{appointment_id}/cancel` | Cancel a booking | Signed in |
| `POST /appointments/{appointment_id}/outcome` | Record that a patient came or did not | Doctor |
| `GET /desk/day` | Every doctor's bookings and free slots for one day, for the front desk | Staff: schedule |
| `GET /schedule` | The doctor’s bookings | Doctor |

## Patient register

| Route | Purpose | Who |
| --- | --- | --- |
| `GET /directory` | Find a registered patient | Staff: directory |
| `POST /directory` | Register a patient | Staff: desk |
| `GET /directory/{patient_id}` | Contact details, visits and bills of a patient | Staff: directory |
| `PATCH /directory/{patient_id}` | Edit contact details | Staff: desk |
| `POST /directory/{patient_id}/invite` | A link that lets a desk-registered patient set their own password and see their record | Staff: desk |

## Queue

| Route | Purpose | Who |
| --- | --- | --- |
| `GET /queue` | Today’s queue | Staff: queue |
| `POST /queue` | Check a patient in and give a token | Staff: desk |
| `POST /encounters/{encounter_id}/triage` | Save measurements and mark the patient ready | Staff: triage |
| `POST /encounters/{encounter_id}/leave` | The patient left before being seen | Staff: desk |
| `GET /me/queue` | The patient’s own token and place | Signed in |
| `GET /board/{board_key}` | Token numbers for the waiting room screen | Anyone |

## Consultations

| Route | Purpose | Who |
| --- | --- | --- |
| `GET /encounters/{encounter_id}` | One visit: note, prescription and tests | Signed in |
| `GET /patients/{patient_id}/encounters` | A patient’s visits | Signed in |
| `POST /encounters/{encounter_id}/start` | Start the consultation | Doctor |
| `POST /encounters/{encounter_id}/pause` | Put the patient back in the queue | Doctor |
| `PUT /encounters/{encounter_id}/note` | Save the note while writing | Doctor |
| `POST /encounters/{encounter_id}/sign` | Sign and finish the visit | Doctor |
| `POST /encounters/{encounter_id}/orders` | Order tests | Doctor |
| `POST /encounters/{encounter_id}/addenda` | Add to a signed note | Doctor |

## Laboratory

| Route | Purpose | Who |
| --- | --- | --- |
| `GET /lab/orders` | Tests by state | Staff: lab |
| `POST /lab/orders/{order_id}/collect` | The sample was taken | Staff: lab |
| `POST /lab/orders/{order_id}/results` | Enter results | Staff: lab |
| `POST /lab/orders/{order_id}/release` | Release the report | Staff: lab |
| `POST /lab/orders/{order_id}/cancel` | Cancel a test, with a reason | Signed in |

## Billing

| Route | Purpose | Who |
| --- | --- | --- |
| `GET /invoices` | List invoices | Staff: billing |
| `GET /patients/{patient_id}/invoices` | Patient invoices | Signed in |
| `GET /invoices/{invoice_id}` | One invoice with its payments | Signed in |
| `POST /invoices` | Create invoice | Staff: billing |
| `POST /invoices/{invoice_id}/items` | Add a service to an invoice | Staff: billing |
| `POST /invoices/{invoice_id}/payments` | Record a payment | Staff: billing |
| `POST /invoices/{invoice_id}/discount` | Give a discount, with a reason | Staff: billing |
| `POST /invoices/{invoice_id}/refund` | Record a refund (administrators) | Staff: billing |
| `POST /invoices/{invoice_id}/void` | Void an invoice (administrators) | Staff: billing |

## Services and prices

| Route | Purpose | Who |
| --- | --- | --- |
| `GET /services` | The clinic’s services and prices | Signed in |
| `POST /services` | Add a service | Staff: catalogue |
| `PUT /services/{service_id}` | Change a service or its price | Staff: catalogue |

## Clinic

| Route | Purpose | Who |
| --- | --- | --- |
| `GET /clinic` | Clinic details | Staff: clinic |
| `PUT /clinic` | Change clinic details | Staff: clinic |
| `GET /clinic/setup` | What is left to set up | Staff: reports |
| `GET /clinic/activity` | Administrative changes, and who opened which patient's information | Staff: clinic |
| `GET /reports` | Visits, waiting times and money for the last few days | Staff: reports |

## Staff

| Route | Purpose | Who |
| --- | --- | --- |
| `GET /staff` | Staff and open invitations | Staff: staff |
| `POST /staff/invitations` | Invite a staff member | Staff: staff |
| `DELETE /staff/invitations/{invitation_id}` | Cancel a staff invitation | Staff: staff |
| `PUT /staff/{staff_id}` | Change role, department or administrator | Staff: staff |
| `POST /staff/{staff_id}/deactivate` | Remove access and sign out everywhere | Staff: staff |
| `POST /staff/{staff_id}/reset-two-step` | For someone who lost their phone and recovery codes. They set it up again at the next sign-in | Staff: staff |
| `POST /staff/{staff_id}/reactivate` | Give access back | Staff: staff |

## Notifications

| Route | Purpose | Who |
| --- | --- | --- |
| `GET /notifications` | Notifications of the signed-in person | Signed in |
| `POST /notifications/read` | Mark notifications as read | Signed in |
| `GET /events` | One long-lived connection per tab. Events: notification, patient.changed, message.created, typing, upload.progress | Signed in |
