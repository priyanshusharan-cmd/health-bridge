import { ClinicToday } from '@/features/clinic/ClinicToday';
import { DoctorToday } from '@/features/doctor/DoctorToday';
import { PatientHome } from '@/features/home/PatientHome';
import { useUser } from '@/lib/auth';

export default function Start() {
  const { role } = useUser();
  if (role === 'patient') return <PatientHome />;
  if (role === 'clinician') return <DoctorToday />;
  return <ClinicToday />;
}
