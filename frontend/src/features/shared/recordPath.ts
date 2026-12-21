export function recordPath(pid: string, rid: string, clinician: boolean) {
  return clinician ? `/patients/${pid}/records/${rid}` : `/records/${rid}`;
}
