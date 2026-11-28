import type { ImageSource } from "expo-image";

/**
 * expo-image sources for trip photos. Convex file URLs can change between queries, so the cache key is the storage id:
 * a photo seen once comes from the phone's memory / disk cache after that (cachePolicy "memory-disk").
 */
export interface PhotoUrls {
  url: string | null;
  /** The ~400 px preview (older photos: the full url) */
  thumbUrl?: string | null;
  key?: string;
  thumbKey?: string;
}

/** The grid / list preview. */
export const thumbSource = (photo: PhotoUrls): ImageSource | null => {
  const uri = photo.thumbUrl ?? photo.url;
  return uri ? { uri, ...(photo.thumbKey ?? photo.key ? { cacheKey: photo.thumbKey ?? photo.key } : {}) } : null;
};

/** The full photo (viewer). */
export const fullSource = (photo: PhotoUrls): ImageSource | null => (photo.url ? { uri: photo.url, ...(photo.key ? { cacheKey: photo.key } : {}) } : null);

export const PHOTO_CACHE = "memory-disk" as const;
