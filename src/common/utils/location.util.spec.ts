import { BadRequestException } from '@nestjs/common';
import { LocationType } from '../enums/location-type.enum';
import { normalizeLocation } from './location.util';

describe('normalizeLocation', () => {
  it('sets lat and long to null when locationType is manual', () => {
    const result = normalizeLocation({
      address: '12 Rue Didouche Mourad',
      locationType: LocationType.MANUAL,
      lat: 36.75,
      long: 3.05,
    });

    expect(result).toEqual({
      address: '12 Rue Didouche Mourad',
      locationType: LocationType.MANUAL,
      lat: null,
      long: null,
    });
  });

  it('defaults locationType to manual with null coordinates', () => {
    const result = normalizeLocation({ address: 'Zone Industrielle' });

    expect(result).toEqual({
      address: 'Zone Industrielle',
      locationType: LocationType.MANUAL,
      lat: null,
      long: null,
    });
  });

  it('stores lat and long when locationType is map', () => {
    const result = normalizeLocation({
      locationType: LocationType.MAP,
      lat: 36.7538,
      long: 3.0588,
    });

    expect(result).toEqual({
      address: '36.753800, 3.058800',
      locationType: LocationType.MAP,
      lat: 36.7538,
      long: 3.0588,
    });
  });

  it('throws BadRequestException when locationType is map without coordinates', () => {
    expect(() =>
      normalizeLocation({ locationType: LocationType.MAP, lat: null, long: null }),
    ).toThrow(BadRequestException);
  });

  it('clears lat and long when updating from map to manual', () => {
    const result = normalizeLocation(
      { locationType: LocationType.MANUAL, address: 'Nouvelle adresse' },
      {
        address: '36.753800, 3.058800',
        locationType: LocationType.MAP,
        lat: 36.7538,
        long: 3.0588,
      },
    );

    expect(result).toEqual({
      address: 'Nouvelle adresse',
      locationType: LocationType.MANUAL,
      lat: null,
      long: null,
    });
  });

  it('allows updating from manual to map with coordinates', () => {
    const result = normalizeLocation(
      { locationType: LocationType.MAP, lat: 35.6971, long: -0.6308 },
      {
        address: 'Ancienne adresse',
        locationType: LocationType.MANUAL,
        lat: null,
        long: null,
      },
    );

    expect(result).toEqual({
      address: 'Ancienne adresse',
      locationType: LocationType.MAP,
      lat: 35.6971,
      long: -0.6308,
    });
  });
});
