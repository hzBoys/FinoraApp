import { useState } from 'react';
import { UserProfile } from '../models/types';
import { showFinoraDialog, showFinoraToast } from '../views/components/feedback/FinoraFeedback';

export const INITIAL_USER: UserProfile = {
  id: 1,
  nama: 'Pengguna',
  username: 'userfinora',
  email: 'user@finora.app',
  avatarUri: null,
  role: 'Pengguna Finora',
};

export function useUserProfile() {
  const [user, setUser] = useState<UserProfile>(INITIAL_USER);

  const updateProfile = (data: Partial<UserProfile>) => {
    setUser((prev) => ({
      ...prev,
      ...data,
    }));
  };

  const pickAvatar = async () => {
    let ImagePicker: any = null;
    try {
      ImagePicker = require('expo-image-picker');
    } catch {
      ImagePicker = null;
    }

    if (ImagePicker && ImagePicker.launchImageLibraryAsync) {
      try {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          showFinoraToast({
            title: 'Izin Akses Diperlukan',
            message: 'Finora membutuhkan izin galeri untuk memilih foto profil.',
            variant: 'error',
          });
          return;
        }
        const result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          allowsEditing: true,
          aspect: [1, 1],
          quality: 0.8,
        });
        if (!result.canceled && result.assets && result.assets.length > 0) {
          updateProfile({ avatarUri: result.assets[0].uri });
        }
      } catch {
        showFinoraToast({ title: 'Gagal', message: 'Terjadi kendala saat membuka galeri foto.', variant: 'error' });
      }
    } else {
      showFinoraDialog({
        title: 'Foto Profil',
        message: 'Pilih opsi foto profil demo atau hapus foto.',
        actions: [
          ...(user.avatarUri
            ? [
                {
                  label: 'Hapus Foto (Gunakan Inisial)',
                  style: 'destructive' as const,
                  onPress: () => updateProfile({ avatarUri: null }),
                },
              ]
            : []),
          {
            label: 'Gunakan Avatar 1 (Pria)',
            onPress: () =>
              updateProfile({
                avatarUri:
                  'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=300&auto=format&fit=crop&q=80',
              }),
          },
          {
            label: 'Gunakan Avatar 2 (Wanita)',
            onPress: () =>
              updateProfile({
                avatarUri:
                  'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=300&auto=format&fit=crop&q=80',
              }),
          },
        ],
      });
    }
  };

  return {
    user,
    updateProfile,
    pickAvatar,
  };
}
