import { PublicKey } from '@solana/web3.js';
import * as multisig from '@sqds/multisig';

// Address of a Squads V4 multisig's vault, the account that holds its funds and authorities.
export function vaultPda(address: string, index = 0): string {
  const [pda] = multisig.getVaultPda({ multisigPda: new PublicKey(address), index });
  return pda.toBase58();
}

// The same for the older Squads V3, which numbers its vaults from 1.
export function vaultPdaV3(address: string, index: number, program: PublicKey): string {
  const i = Buffer.alloc(4);
  i.writeUInt32LE(index);
  return PublicKey.findProgramAddressSync([Buffer.from('squad'), new PublicKey(address).toBuffer(), i, Buffer.from('authority')], program)[0].toBase58();
}
