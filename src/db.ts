import pg from 'pg';
import { config } from './config.ts';

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 5 });

/** pgvector serialises vectors as '[0.1,0.2,...]'. */
export const toVector = (v: number[]) => `[${v.join(',')}]`;
