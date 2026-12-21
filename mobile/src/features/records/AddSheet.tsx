import { useQueryClient } from '@tanstack/react-query';
import { Camera, FileText, Images, type LucideIcon } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable } from 'react-native';
import { plural } from '@web/lib/format';
import type { UploadJob } from '@web/lib/types';
import { api, errorMessage } from '@/lib/api';
import { chooseFiles, choosePhotos, takePhoto, type Picked } from '@/lib/files';
import { keys } from '@/lib/queries';
import { FormError, Grow, List, Loading, Row, Sheet, Text, space, toast, useColors } from '@/ui';

const WAYS: { title: string; note: string; Icon: LucideIcon; pick: () => Promise<Picked[]> }[] = [
  { title: 'Take a photo', note: 'Lay the page flat, in good light.', Icon: Camera, pick: takePhoto },
  { title: 'Choose photos', note: 'Reports you have already photographed.', Icon: Images, pick: choosePhotos },
  { title: 'Choose a file', note: 'PDF, image or text, up to 15 MB.', Icon: FileText, pick: chooseFiles },
];

function sendOne(pid: string, file: Picked) {
  const form = new FormData();
  form.append('file', file.body, file.name);
  form.append('filename', file.name);
  form.append('idempotency_key', `${Date.now()}-${Math.random().toString(36).slice(2)}`);
  return api.post<UploadJob>(`/patients/${pid}/records`, form);
}

export function AddSheet({ pid, onClose }: { pid: string; onClose: () => void }) {
  const c = useColors();
  const qc = useQueryClient();
  const [sending, setSending] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);

  const add = async (pick: () => Promise<Picked[]>) => {
    setProblems([]);
    try {
      const files = await pick();
      if (!files.length) return;
      setSending(true);
      const failed: string[] = [];
      for (const file of files)
        await sendOne(pid, file).catch((err) => failed.push(`${file.name}: ${errorMessage(err)}`));
      for (const area of ['records', 'overview']) void qc.invalidateQueries({ queryKey: keys.area(pid, area) });
      const added = files.length - failed.length;
      if (added) toast.success(`${plural(added, 'file')} added. The text is being read now.`);
      if (failed.length) setProblems(failed);
      else onClose();
    } catch (err) {
      setProblems([errorMessage(err)]);
    } finally {
      setSending(false);
    }
  };

  return (
    <Sheet title="Add records" onClose={onClose}>
      <FormError message={problems.join('\n')} />
      {sending ? (
        <Loading label="Sending" />
      ) : (
        <List items={WAYS} keyOf={(way) => way.title}>
          {({ title, note, Icon, pick }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={title}
              accessibilityHint={note}
              onPress={() => void add(pick)}
              style={({ pressed }) => ({
                paddingVertical: space.lg,
                backgroundColor: pressed ? c.band : 'transparent',
              })}
            >
              <Row gap="lg">
                <Icon size={26} color={c.ink} strokeWidth={1.5} />
                <Grow>
                  <Text strong>{title}</Text>
                  <Text v="small" tone="mute">
                    {note}
                  </Text>
                </Grow>
              </Row>
            </Pressable>
          )}
        </List>
      )}
    </Sheet>
  );
}
