import 'dotenv/config';

const HELIUS_API_KEY = process.env.HELIUS_API_KEY || '';
// api.helius.xyz refuses Node's default user agent.
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

interface WalletIdentity {
  address: string;
  name: string;
  tags: string[];
  type: string;
}

// Names for up to 100 wallets. Wallets without one are left out.
export async function batchWalletIdentity(addresses: string[]): Promise<WalletIdentity[]> {
  if (addresses.length === 0) return [];
  if (addresses.length > 100) throw new Error('Max 100 addresses per batch');
  const resp = await fetch(`https://api.helius.xyz/v1/wallet/batch-identity?api-key=${HELIUS_API_KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': USER_AGENT },
    body: JSON.stringify({ addresses }),
  });
  if (!resp.ok) throw new Error(`batchWalletIdentity failed: ${resp.status} ${await resp.text()}`);
  return (await resp.json()) as WalletIdentity[];
}
