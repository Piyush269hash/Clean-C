import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';
import { DEFAULT_PRICING_CONFIG } from '../src/config/constants';

const prisma = new PrismaClient();

const GARMENTS = [
  { name: 'Bedsheet', slug: 'bedsheet', ironPriceInr: 15, washPriceInr: 16, sortOrder: 1 },
  { name: 'Leggings / Pajama', slug: 'leggings-pajama', ironPriceInr: 11, washPriceInr: 12, sortOrder: 2 },
  { name: 'Pant', slug: 'pant', ironPriceInr: 11, washPriceInr: 12, sortOrder: 3 },
  { name: 'Pillowcase', slug: 'pillowcase', ironPriceInr: 10, washPriceInr: 11, sortOrder: 4 },
  { name: 'Polo', slug: 'polo', ironPriceInr: 10, washPriceInr: 12, sortOrder: 5 },
  { name: 'Shirt', slug: 'shirt', ironPriceInr: 11, washPriceInr: 12, sortOrder: 6 },
  { name: 'Shorts', slug: 'shorts', ironPriceInr: 10, washPriceInr: 11, sortOrder: 7 },
  { name: 'Skirt', slug: 'skirt', ironPriceInr: 12, washPriceInr: 13, sortOrder: 8 },
  { name: 'Socks', slug: 'socks', ironPriceInr: 10, washPriceInr: 11, sortOrder: 9 },
  { name: 'Sweater', slug: 'sweater', ironPriceInr: 15, washPriceInr: 16, sortOrder: 10 },
  { name: 'Sweatpants', slug: 'sweatpants', ironPriceInr: 14, washPriceInr: 15, sortOrder: 11 },
  { name: 'T-shirt', slug: 't-shirt', ironPriceInr: 11, washPriceInr: 12, sortOrder: 12 },
  { name: 'Towel', slug: 'towel', ironPriceInr: 12, washPriceInr: 13, sortOrder: 13 },
  { name: 'Dress', slug: 'dress', ironPriceInr: 15, washPriceInr: 16, sortOrder: 14 },
  { name: 'Hoodie', slug: 'hoodie', ironPriceInr: 15, washPriceInr: 16, sortOrder: 15 },
  { name: 'Jeans', slug: 'jeans', ironPriceInr: 15, washPriceInr: 16, sortOrder: 16 },
  { name: 'Others', slug: 'others', ironPriceInr: 13, washPriceInr: 13, sortOrder: 17 },
  // Excluded garments
  { name: 'Shoes', slug: 'shoes', ironPriceInr: 0, washPriceInr: 0, isExcluded: true, sortOrder: 90 },
  { name: 'Blankets', slug: 'blankets', ironPriceInr: 0, washPriceInr: 0, isExcluded: true, sortOrder: 91 },
  { name: 'Carpets', slug: 'carpets', ironPriceInr: 0, washPriceInr: 0, isExcluded: true, sortOrder: 92 },
  { name: 'Undergarments', slug: 'undergarments', ironPriceInr: 0, washPriceInr: 0, isExcluded: true, sortOrder: 93 },
];

const JAIPUR_AREAS = [
  { name: 'Jagatpura', pincodes: ['302017', '302025'] },
  { name: 'Bhankrota / Vrindavan Vihar', pincodes: ['302026'] },
  { name: 'Mahatma Gandhi Nagar / Purani Chungi', pincodes: ['302021', '302019'] },
  { name: 'Ajmer Road', pincodes: ['302006', '302021', '302024'] },
  { name: 'Tonk Road', pincodes: ['302015', '302018', '302022'] },
  { name: 'Pratap Nagar', pincodes: ['302033'] },
  { name: 'Ramnagriya', pincodes: ['302017'] },
  { name: 'Tagore Nagar / Vidhyut Nagar / Shalimar Bagh', pincodes: ['302021'] },
];

const TIME_SLOTS = [
  { label: '10:00 AM - 11:00 AM', startTime: '10:00', endTime: '11:00', maxCapacity: 6, isBreak: false },
  { label: '11:00 AM - 12:00 PM', startTime: '11:00', endTime: '12:00', maxCapacity: 6, isBreak: false },
  { label: '12:00 PM - 01:00 PM (Lunch Break)', startTime: '12:00', endTime: '13:00', maxCapacity: 0, isBreak: true },
  { label: '01:00 PM - 02:00 PM', startTime: '13:00', endTime: '14:00', maxCapacity: 6, isBreak: false },
  { label: '02:00 PM - 03:00 PM', startTime: '14:00', endTime: '15:00', maxCapacity: 6, isBreak: false },
  { label: '03:00 PM - 04:00 PM', startTime: '15:00', endTime: '16:00', maxCapacity: 6, isBreak: false },
  { label: '04:00 PM - 05:00 PM', startTime: '16:00', endTime: '17:00', maxCapacity: 6, isBreak: false },
  { label: '05:00 PM - 06:00 PM', startTime: '17:00', endTime: '18:00', maxCapacity: 6, isBreak: false },
];

async function main() {
  const today = new Date().toISOString().slice(0, 10);

  // 1. Garment categories
  for (const g of GARMENTS) {
    await prisma.garmentCategory.upsert({
      where: { slug: g.slug },
      update: {
        name: g.name,
        ironPriceInr: g.ironPriceInr,
        washPriceInr: g.washPriceInr,
        isExcluded: Boolean(g.isExcluded),
        sortOrder: g.sortOrder,
      },
      create: {
        name: g.name,
        slug: g.slug,
        ironPriceInr: g.ironPriceInr,
        washPriceInr: g.washPriceInr,
        isExcluded: Boolean(g.isExcluded),
        sortOrder: g.sortOrder,
      },
    });
  }

  // 2. Pricing configuration keys
  for (const [key, val] of Object.entries(DEFAULT_PRICING_CONFIG)) {
    await prisma.pricingConfiguration.upsert({
      where: { key },
      update: {
        valueJson: JSON.stringify(val),
      },
      create: {
        key,
        valueJson: JSON.stringify(val),
        description: `Configurable rule for ${key}`,
      },
    });
  }

  // 3. Jaipur service areas
  for (const area of JAIPUR_AREAS) {
    await prisma.serviceArea.upsert({
      where: { name: area.name },
      update: { pincodesJson: JSON.stringify(area.pincodes) },
      create: {
        name: area.name,
        pincodesJson: JSON.stringify(area.pincodes),
        isEnabled: true,
        notes: 'Initial Jaipur MVP service area (configure exact polygon boundaries before launch)',
      },
    });
  }

  // 4. Time slots
  for (const slot of TIME_SLOTS) {
    await prisma.timeSlot.upsert({
      where: { label: slot.label },
      update: {},
      create: slot,
    });
  }

  // 5. Admin user
  const adminPasswordHash = await bcrypt.hash('Admin@CleanC2026', 10);
  await prisma.user.upsert({
    where: { phone: '+919000000001' },
    update: {},
    create: {
      phone: '+919000000001',
      email: 'admin@cleanc.in',
      passwordHash: adminPasswordHash,
      name: 'Clean C Admin',
      role: 'ADMIN',
    },
  });

  // 6. Demo customer
  const customerUser = await prisma.user.upsert({
    where: { phone: '+919876543210' },
    update: {},
    create: {
      phone: '+919876543210',
      email: 'priya@example.com',
      name: 'Priya Sharma',
      role: 'CUSTOMER',
      customerProfile: {
        create: { preferredLanguage: 'en' },
      },
    },
    include: { customerProfile: true },
  });

  const jagatpura = await prisma.serviceArea.findUnique({ where: { name: 'Jagatpura' } });
  if (customerUser.customerProfile) {
    const existingAddr = await prisma.address.findFirst({
      where: { customerId: customerUser.customerProfile.id },
    });
    if (!existingAddr) {
      await prisma.address.create({
        data: {
          customerId: customerUser.customerProfile.id,
          label: 'Hostel / Flat',
          line1: 'B-204, Akshay Patra Apartments',
          landmark: 'Near Akshay Patra Temple',
          areaName: 'Jagatpura',
          pincode: '302017',
          city: 'Jaipur',
          state: 'Rajasthan',
          lat: 26.8124,
          lng: 75.8648,
          serviceAreaId: jagatpura?.id ?? null,
          isDefault: true,
        },
      });
    }
  }

  // 7. Employees & Pairs
  const staffHash = await bcrypt.hash('Staff@CleanC2026', 10);

  const driver1 = await prisma.user.upsert({
    where: { phone: '+919000000101' },
    update: {},
    create: {
      phone: '+919000000101',
      passwordHash: staffHash,
      name: 'रमेश भैया (Ramesh)',
      role: 'DRIVER',
      employeeProfile: {
        create: {
          employeeCode: 'DRV-001',
          roleType: 'DRIVER',
          status: 'AVAILABLE',
          currentLat: 26.818,
          currentLng: 75.86,
          locationSharingEnabled: true,
          vehicleInfo: 'Scooter RJ-14-CC-1001',
        },
      },
    },
    include: { employeeProfile: true },
  });

  const washer1 = await prisma.user.upsert({
    where: { phone: '+919000000201' },
    update: {},
    create: {
      phone: '+919000000201',
      passwordHash: staffHash,
      name: 'सुनीता आंटी (Sunita)',
      role: 'WASHER',
      employeeProfile: {
        create: {
          employeeCode: 'WSH-001',
          roleType: 'WASHER',
          status: 'AVAILABLE',
        },
      },
    },
    include: { employeeProfile: true },
  });

  if (driver1.employeeProfile && washer1.employeeProfile) {
    const existingPair = await prisma.driverWasherPair.findFirst({
      where: { driverId: driver1.employeeProfile.id, serviceDate: today },
    });
    if (!existingPair) {
      await prisma.driverWasherPair.create({
        data: {
          name: 'Pair Alpha (Jagatpura)',
          driverId: driver1.employeeProfile.id,
          washerId: washer1.employeeProfile.id,
          serviceDate: today,
          status: 'AVAILABLE',
          maxDailyCapacity: 8,
          currentLat: 26.818,
          currentLng: 75.86,
        },
      });
    }
  }

  // Admin general configuration
  await prisma.adminConfiguration.upsert({
    where: { key: 'operating_hours' },
    update: {},
    create: {
      key: 'operating_hours',
      valueJson: JSON.stringify({
        openTime: '10:00',
        closeTime: '18:00',
        breakStart: '12:00',
        breakEnd: '13:00',
      }),
      description: 'Clean C daily operating hours and lunch break (Jaipur)',
    },
  });

  console.log('Clean C seed completed successfully.');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
