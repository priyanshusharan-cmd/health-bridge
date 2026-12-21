/** In a browser, used while developing, the file dialogs are the browser's and a document opens in a new tab. */
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { SERVER } from './server';
import type { Picked } from './files';

export async function chooseFiles(): Promise<Picked[]> {
  const chosen = await DocumentPicker.getDocumentAsync({ multiple: true });
  return (chosen.assets ?? []).flatMap((a) => (a.file ? [{ name: a.name, body: a.file }] : []));
}

export async function choosePhotos(): Promise<Picked[]> {
  const chosen = await ImagePicker.launchImageLibraryAsync({ allowsMultipleSelection: true });
  return (chosen.assets ?? []).flatMap((a) => (a.file ? [{ name: a.file.name, body: a.file }] : []));
}

export const takePhoto = choosePhotos;

export function forgetOpened() {}

export async function openDocument(path: string) {
  window.open(`${SERVER}/api/v1${path}`, '_blank', 'noopener');
}
