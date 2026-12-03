import bcrypt from 'bcryptjs';
import fs from 'fs';
import path from 'path';
import { PrismaClient, UserRole } from './generated/client';

/**
 * Loads environment variables from `.env.local` and `.env` if not already set in process.env.
 */
function loadLocalEnv(): void {
  const envFiles = ['.env.local', '.env'];
  for (const fileName of envFiles) {
    const filePath = path.resolve(__dirname, '..', fileName);
    if (!fs.existsSync(filePath)) continue;

    const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIndex = line.indexOf('=');
      if (eqIndex <= 0) continue;

      const key = line.slice(0, eqIndex).trim();
      let value = line.slice(eqIndex + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (!(key in process.env)) {
        process.env[key] = value;
      }
    }
  }
}

loadLocalEnv();

const prisma = new PrismaClient();

interface StaffSeedEntry {
  emailEnv: string;
  defaultEmail: string;
  passwordEnv: string;
  fallbackPasswordEnv?: string;
  role: UserRole;
  name: string;
}

const PORTAL_STAFF_SEED: StaffSeedEntry[] = [
  {
    emailEnv: 'SEED_SUPER_ADMIN_EMAIL',
    defaultEmail: 'kingofchristministries23@gmail.com',
    passwordEnv: 'SEED_SUPER_ADMIN_PASSWORD',
    role: 'SUPER_ADMIN',
    name: 'Bishop Kurra Kristhu Raju',
  },
  {
    emailEnv: 'SEED_ADMIN_EMAIL',
    defaultEmail: 'admin@kcm-church.com',
    passwordEnv: 'SEED_ADMIN_PASSWORD',
    role: 'ADMIN',
    name: 'Admin Leader',
  },
  {
    emailEnv: 'SEED_PASTOR_KRISTHURAJU_EMAIL',
    defaultEmail: 'pastor.kristhuraju@kcm-church.com',
    passwordEnv: 'SEED_PASTOR_KRISTHURAJU_PASSWORD',
    fallbackPasswordEnv: 'SEED_PASTOR_PASSWORD',
    role: 'PASTOR',
    name: 'Pastor Kristhuraju',
  },
  {
    emailEnv: 'SEED_PASTOR_DAVID_EMAIL',
    defaultEmail: 'pastor.david@kcm-church.com',
    passwordEnv: 'SEED_PASTOR_DAVID_PASSWORD',
    fallbackPasswordEnv: 'SEED_PASTOR_PASSWORD',
    role: 'PASTOR',
    name: 'Pastor David',
  },
  {
    emailEnv: 'SEED_EVENT_MANAGER_EMAIL',
    defaultEmail: 'eventmanager@kcm-church.com',
    passwordEnv: 'SEED_EVENT_MANAGER_PASSWORD',
    role: 'EVENT_MANAGER',
    name: 'Event Manager',
  },
  {
    emailEnv: 'SEED_EVENT_MANAGEMENT_EMAIL',
    defaultEmail: 'event-management@kcm-church.com',
    passwordEnv: 'SEED_EVENT_MANAGEMENT_PASSWORD',
    fallbackPasswordEnv: 'SEED_EVENT_MANAGER_PASSWORD',
    role: 'EVENT_MANAGER',
    name: 'Event Manager',
  },
];

async function seedPortalStaff(): Promise<void> {
  const saltRounds = 12;

  for (const entry of PORTAL_STAFF_SEED) {
    const email = (process.env[entry.emailEnv] || entry.defaultEmail).toLowerCase().trim();
    const rawPassword =
      process.env[entry.passwordEnv]?.trim() ||
      (entry.fallbackPasswordEnv ? process.env[entry.fallbackPasswordEnv]?.trim() : undefined);

    if (!rawPassword) {
      console.warn(
        `[SEED] Skipping ${entry.role} (${email}): set ${entry.passwordEnv}` +
          (entry.fallbackPasswordEnv ? ` or ${entry.fallbackPasswordEnv}` : '') +
          ' to provision this account.'
      );
      continue;
    }

    const hashedPassword = await bcrypt.hash(rawPassword, saltRounds);

    await prisma.user.upsert({
      where: { email },
      update: {
        name: entry.name,
        role: entry.role,
        password: hashedPassword,
      },
      create: {
        email,
        name: entry.name,
        role: entry.role,
        password: hashedPassword,
      },
    });

    console.info(`[SEED] Provisioned ${entry.role} account: ${email}`);
  }
}

async function main(): Promise<void> {
  await seedPortalStaff();
}

main()
  .catch((err) => {
    console.error('[SEED] Portal staff seeding failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
