import { readFileSync } from 'node:fs';

export interface Review { id: string; author: string; rating: number; date: string; text: string }
export interface Service { id: string; name: string; text: string }
export interface Post { id: string; date: string; text: string }
export interface Business {
  id: string; name: string; trade: string; city: string; phone: string;
  brand: { primary: string; accent: string; tone: string };
  services: Service[]; reviews: Review[]; posts: Post[];
}

export function loadBusinesses(): Business[] {
  const raw = JSON.parse(readFileSync(new URL('../data/businesses.json', import.meta.url), 'utf8'));
  return raw.businesses;
}
