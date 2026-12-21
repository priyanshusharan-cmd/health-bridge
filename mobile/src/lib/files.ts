import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { day, time } from '@web/lib/format';
import { ApiError, api } from './api';

export interface Picked {
  name: string;
  body: Blob;
}

const ACCEPTED = ['application/pdf', 'image/png', 'image/jpeg', 'text/plain'];
const AT_ONCE = 10;

// `File` of expo-file-system reads itself from disk when it is sent, but is not declared as a Blob.
const onDisk = (uri: string) => new File(uri) as unknown as Blob;

const extension = (mime?: string) => (mime === 'image/png' ? 'png' : 'jpg');

/** Quality below 1 also turns the phone's own HEIC format into JPEG, which the server can read. */
const PHOTO: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.85, exif: false };

export async function chooseFiles(): Promise<Picked[]> {
  const chosen = await DocumentPicker.getDocumentAsync({ type: ACCEPTED, multiple: true });
  return (chosen.assets ?? []).map((a) => ({ name: a.name, body: a.file ?? onDisk(a.uri) }));
}

export async function choosePhotos(): Promise<Picked[]> {
  const chosen = await ImagePicker.launchImageLibraryAsync({
    ...PHOTO,
    allowsMultipleSelection: true,
    selectionLimit: AT_ONCE,
  });
  return (chosen.assets ?? []).map((a, i) => ({
    name: a.fileName ?? `Photo ${i + 1}.${extension(a.mimeType)}`,
    body: a.file ?? onDisk(a.uri),
  }));
}

export async function takePhoto(): Promise<Picked[]> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted)
    throw new ApiError(0, 'Allow HealthBridge to use the camera in your phone’s settings.', 'no_camera');
  const taken = await ImagePicker.launchCameraAsync(PHOTO);
  const now = new Date();
  return (taken.assets ?? []).map((a) => ({
    name: `Photo ${day(now, { year: true })} ${time(now).replace(':', '.')}.${extension(a.mimeType)}`,
    body: a.file ?? onDisk(a.uri),
  }));
}

const opened = () => new Directory(Paths.cache, 'opened');

/** Documents are only on the phone while they are being looked at; each new one, and signing out, removes the last. */
export function forgetOpened() {
  const folder = opened();
  if (folder.exists) folder.delete();
}

/** Shows a document in the phone's own viewer, which can also zoom, print and share it. */
export async function openDocument(path: string, name: string) {
  const bytes = await api.bytes(path);
  forgetOpened();
  const folder = opened();
  folder.create({ intermediates: true });
  const file = new File(folder, name.replace(/[/\\:]/g, '-'));
  file.write(bytes);
  if (!(await File.canPreview(file)))
    throw new ApiError(0, 'No app on this phone can open this kind of file.', 'no_viewer');
  await File.preview(file);
}
