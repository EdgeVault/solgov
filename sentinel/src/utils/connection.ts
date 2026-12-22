// The shared RPC connection.

import 'dotenv/config';
import { Connection } from '@solana/web3.js';

export function getConnection(): Connection {
  const rpcUrl = process.env.HELIUS_RPC_URL;
  if (!rpcUrl) {
    console.error('Missing HELIUS_RPC_URL in .env');
    process.exit(1);
  }

  return new Connection(rpcUrl, {
    commitment: 'confirmed',
    confirmTransactionInitialTimeout: 30000,
  });
}
