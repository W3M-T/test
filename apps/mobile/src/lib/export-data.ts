/** "Download your data": fetch the export and hand the user a JSON file (GDPR/CCPA access right). */
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import { getApi } from './api';

export async function downloadMyData(): Promise<void> {
  const data = await getApi().exportData();
  const json = JSON.stringify(data, null, 2);
  const name = `poddn-data-${new Date().toISOString().slice(0, 10)}.json`;
  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return;
  }
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  await file.write(json);
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle: 'Your Poddn data', UTI: 'public.json' });
  }
}
