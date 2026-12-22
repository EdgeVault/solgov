// The shared RPC connection.

import 'dotenv/config';
import type { Connection } from '@solana/web3.js';
import { openConnection } from './rpc-read';

export function getConnection(): Connection {
  const rpcUrl = process.env.HELIUS_RPC_URL;
  if (!rpcUrl) {
    console.error('Missing HELIUS_RPC_URL in .env');
    process.exit(1);
  }

  return openConnection(rpcUrl);
}
