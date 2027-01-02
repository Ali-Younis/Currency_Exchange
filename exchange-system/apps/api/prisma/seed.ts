import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import * as bcrypt from 'bcryptjs';
import { WORLD_CURRENCIES } from './world-currencies';

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL ?? '',
});
const prisma = new PrismaClient({ adapter });

const DEFAULT_CURRENCIES = [
  { code: 'GBP', nameEn: 'British Pound',        nameAr: 'الجنيه الإسترليني', symbol: '£',   countryCode: 'GB', sortOrder: 1 },
  { code: 'USD', nameEn: 'US Dollar',             nameAr: 'الدولار الأمريكي',  symbol: '$',   countryCode: 'US', sortOrder: 2 },
  { code: 'EUR', nameEn: 'Euro',                  nameAr: 'اليورو',            symbol: '€',   countryCode: 'EU', sortOrder: 3 },
  { code: 'JOD', nameEn: 'Jordanian Dinar',       nameAr: 'الدينار الأردني',   symbol: 'JD',  countryCode: 'JO', sortOrder: 4 },
  { code: 'SAR', nameEn: 'Saudi Riyal',           nameAr: 'الريال السعودي',    symbol: '﷼',   countryCode: 'SA', sortOrder: 5 },
  { code: 'AED', nameEn: 'UAE Dirham',            nameAr: 'الدرهم الإماراتي',  symbol: 'د.إ', countryCode: 'AE', sortOrder: 6 },
  { code: 'CHF', nameEn: 'Swiss Franc',           nameAr: 'الفرنك السويسري',   symbol: 'Fr',  countryCode: 'CH', sortOrder: 7 },
  { code: 'EGP', nameEn: 'Egyptian Pound',        nameAr: 'الجنيه المصري',     symbol: 'E£',  countryCode: 'EG', sortOrder: 8 },
  { code: 'BHD', nameEn: 'Bahraini Dinar',        nameAr: 'الدينار البحريني',  symbol: '.د.ب',countryCode: 'BH', sortOrder: 9 },
  { code: 'AUD', nameEn: 'Australian Dollar',     nameAr: 'الدولار الأسترالي', symbol: 'A$',  countryCode: 'AU', sortOrder: 10 },
  { code: 'CAD', nameEn: 'Canadian Dollar',       nameAr: 'الدولار الكندي',    symbol: 'C$',  countryCode: 'CA', sortOrder: 11 },
  { code: 'TRY', nameEn: 'Turkish Lira',          nameAr: 'الليرة التركية',    symbol: '₺',   countryCode: 'TR', sortOrder: 12 },
];

async function main() {
  console.log('Seeding database…');

  // ── Currencies ───────────────────────────────────────────────
  for (const c of DEFAULT_CURRENCIES) {
    await prisma.currency.upsert({
      where:  { code: c.code },
      update: { countryCode: c.countryCode },
      create: { ...c, isActive: true },
    });
  }
  console.log(`✓ ${DEFAULT_CURRENCIES.length} currencies seeded`);

  // ── All world currencies, inactive until manually activated ──
  // update: {} — existing rows keep their name/symbol/order/active state,
  // so deactivated currencies are never reactivated by a restart.
  for (const [i, c] of WORLD_CURRENCIES.entries()) {
    await prisma.currency.upsert({
      where: { code: c.code },
      update: {},
      create: { ...c, isActive: false, sortOrder: 100 + i },
    });
  }
  console.log(`✓ ${WORLD_CURRENCIES.length} world currencies present (new ones inactive)`);

  // ── Admin user ───────────────────────────────────────────────
  const adminExists = await prisma.user.findUnique({ where: { username: 'admin' } });
  if (!adminExists) {
    const passwordHash = await bcrypt.hash('admin1234', 12);
    await prisma.user.create({
      data: {
        username: 'admin',
        passwordHash,
        fullName: 'System Administrator',
        email: 'admin@exchange.local',
        role: 'ADMIN',
        isActive: true,
        forcePasswordChange: true,
      },
    });
    console.log('✓ Admin user created (username: admin, password: admin1234)');
  } else {
    // Only patch missing email — never reset forcePasswordChange (user may have already changed it)
    if (!adminExists.email) {
      await prisma.user.update({ where: { id: adminExists.id }, data: { email: 'admin@exchange.local' } });
      console.log('✓ Admin user: added missing email');
    } else {
      console.log('✓ Admin user already up-to-date');
    }
  }

  console.log('\nSeeding complete.');
  console.log('  Admin → username: admin    password: admin1234    (must change on first login)');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

