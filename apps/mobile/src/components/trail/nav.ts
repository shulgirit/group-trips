import { Linking, Platform, Share } from "react-native";

/** Navigation and sharing links (no native config needed: plain https links and openURL). */

export const wazeUrl = (lat: number, lng: number) => `https://waze.com/ul?ll=${lat},${lng}&navigate=yes`;

export const mapsUrl = (lat: number, lng: number) => (Platform.OS === "ios" ? `https://maps.apple.com/?daddr=${lat},${lng}` : `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`);

export function openUrl(url: string) {
  void Linking.openURL(url).catch(() => undefined);
}

/** Opens WhatsApp with the text; falls back to the system share sheet. */
export async function shareOnWhatsApp(message: string) {
  try {
    await Linking.openURL(`whatsapp://send?text=${encodeURIComponent(message)}`);
  } catch {
    try {
      await Share.share({ message });
    } catch {
      // dismissed
    }
  }
}
