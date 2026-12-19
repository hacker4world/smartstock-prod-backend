import { BadRequestException } from '@nestjs/common';
import { LocationType } from '../enums/location-type.enum';

export interface LocationInput {
  address?: string | null;
  locationType?: LocationType;
  lat?: number | null;
  long?: number | null;
}

export interface NormalizedLocation {
  address?: string;
  locationType: LocationType;
  lat: number | null;
  long: number | null;
}

/**
 * Normalizes location fields for create and update operations.
 * Ensures `lat` and `long` are always `null` when `locationType` is `manual`,
 * and validates coordinates when `locationType` is `map`.
 */
export function normalizeLocation(
  input: LocationInput,
  existing?: LocationInput,
): NormalizedLocation {
  const locationType =
    input.locationType ?? existing?.locationType ?? LocationType.MANUAL;

  if (locationType === LocationType.MANUAL) {
    return {
      ...(input.address !== undefined
        ? { address: input.address ?? undefined }
        : {}),
      locationType: LocationType.MANUAL,
      lat: null,
      long: null,
    };
  }

  const lat = input.lat !== undefined ? input.lat : (existing?.lat ?? null);
  const long = input.long !== undefined ? input.long : (existing?.long ?? null);

  if (lat === null || lat === undefined || long === null || long === undefined) {
    throw new BadRequestException(
      'La latitude et la longitude sont requises pour une localisation sur carte',
    );
  }

  const fallbackAddress = `${Number(lat).toFixed(6)}, ${Number(long).toFixed(6)}`;
  const resolvedAddress =
    input.address !== undefined
      ? input.address || fallbackAddress
      : (existing?.address ?? fallbackAddress);

  return {
    address: resolvedAddress,
    locationType: LocationType.MAP,
    lat: Number(lat),
    long: Number(long),
  };
}
