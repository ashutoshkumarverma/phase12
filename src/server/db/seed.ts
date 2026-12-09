import type { AppDatabase } from './database.ts';
import { PERMISSION_CODES } from '../models/types.ts';
import { generatePublicId } from '../utils/crypto.ts';

export function seedDatabase(db: AppDatabase): void {
  const runSeed = db.transaction(() => {
    // 1. Permissions
    const insertPerm = db.prepare(`
      INSERT OR IGNORE INTO permissions (code, module, description)
      VALUES (?, ?, ?)
    `);
    for (const code of PERMISSION_CODES) {
      const [moduleName] = code.split(':');
      insertPerm.run(code, moduleName, `Permission to ${code.replace(':', ' ')}`);
    }

    // 2. Roles
    const rolesData = [
      { code: 'SUPER_ADMIN', name: 'Super Administrator', description: 'Full system access' },
      { code: 'OPERATIONS_MANAGER', name: 'Operations Manager', description: 'Branch operations, inventory, loyalty, checkpoints, and reporting' },
      { code: 'PROCUREMENT_MANAGER', name: 'Procurement Manager', description: 'Orders, offers, and purchase approvals' },
      { code: 'KYC_OFFICER', name: 'KYC & Onboarding Officer', description: 'Seller onboarding, KYC and category review' },
      { code: 'INSPECTOR', name: 'Device QC Inspector', description: 'Device receiving, physical QC, and IMEI verification' },
      { code: 'LOGISTICS_COORDINATOR', name: 'Logistics Coordinator', description: 'Checkpoints and shipment management' },
      { code: 'INVENTORY_MANAGER', name: 'Inventory Manager', description: 'Warehouse and inventory movement management' },
      { code: 'FINANCE_OFFICER', name: 'Finance & Payout Officer', description: 'Payments, purchase registers, and invoices' },
      { code: 'SUPPORT_AGENT', name: 'Seller Support Agent', description: 'Support tickets and seller communication' },
    ];

    const insertRole = db.prepare(`
      INSERT OR IGNORE INTO roles (code, name, description, is_system)
      VALUES (?, ?, ?, 1)
    `);
    for (const r of rolesData) {
      insertRole.run(r.code, r.name, r.description);
    }

    const rolePermMap: Record<string, readonly string[]> = {
      SUPER_ADMIN: PERMISSION_CODES,
      OPERATIONS_MANAGER: [
        'sellers:read', 'devices:read', 'orders:read', 'orders:manage',
        'offers:create', 'inspections:read', 'purchases:read', 'purchases:approve',
        'checkpoints:read', 'checkpoints:manage', 'shipments:read', 'shipments:manage',
        'pricing:read', 'inventory:read', 'inventory:manage', 'loyalty:read',
        'loyalty:manage', 'branches:read', 'branches:manage', 'reports:read',
      ],
      PROCUREMENT_MANAGER: [
        'sellers:read', 'devices:read', 'orders:read', 'orders:manage',
        'offers:create', 'inspections:read', 'purchases:read', 'purchases:approve',
        'documents:read', 'documents:generate', 'checkpoints:read', 'shipments:read',
        'pricing:read', 'pricing:manage', 'inventory:read', 'inventory:manage',
        'loyalty:read', 'loyalty:manage', 'branches:read', 'reports:read', 'catalog:manage',
      ],
      KYC_OFFICER: [
        'sellers:read', 'sellers:manage', 'sellers:approve_category',
        'kyc:read', 'kyc:review', 'documents:read', 'files:read_any',
      ],
      INSPECTOR: [
        'devices:read', 'devices:verify_imei', 'orders:read', 'inspections:read',
        'inspections:write', 'shipments:read', 'shipments:manage', 'checkpoints:read',
        'files:read_any', 'inventory:read',
      ],
      LOGISTICS_COORDINATOR: [
        'orders:read', 'checkpoints:read', 'checkpoints:manage',
        'shipments:read', 'shipments:manage', 'devices:read', 'inventory:read', 'branches:read',
      ],
      INVENTORY_MANAGER: [
        'devices:read', 'orders:read', 'inventory:read', 'inventory:manage', 'branches:read', 'reports:read',
      ],
      FINANCE_OFFICER: [
        'sellers:read', 'purchases:read', 'payments:read', 'payments:manage',
        'documents:read', 'documents:generate', 'files:read_any', 'reports:read', 'pricing:read',
        'loyalty:read', 'branches:read',
      ],
      SUPPORT_AGENT: [
        'sellers:read', 'orders:read', 'shipments:read', 'support:read', 'support:manage', 'loyalty:read',
      ],
    };

    const getRole = db.prepare('SELECT id FROM roles WHERE code = ?');
    const getPerm = db.prepare('SELECT id FROM permissions WHERE code = ?');
    const insertRolePerm = db.prepare(`
      INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)
    `);

    for (const [roleCode, perms] of Object.entries(rolePermMap)) {
      const roleRow = getRole.get(roleCode) as { id: number } | undefined;
      if (!roleRow) continue;
      for (const permCode of perms) {
        const permRow = getPerm.get(permCode) as { id: number } | undefined;
        if (permRow) {
          insertRolePerm.run(roleRow.id, permRow.id);
        }
      }
    }

    // 3. Configurable Business Rules & Security Settings
    const settings: Array<{ key: string; value: unknown; desc: string; isPublic: number }> = [
      { key: 'auth.otp_expiry_seconds', value: 300, desc: 'OTP validity window in seconds', isPublic: 0 },
      { key: 'auth.otp_max_attempts', value: 5, desc: 'Max verification attempts per OTP', isPublic: 0 },
      { key: 'auth.otp_resend_cooldown_seconds', value: 60, desc: 'Minimum seconds between OTP resends', isPublic: 0 },
      { key: 'auth.otp_hourly_limit', value: 10, desc: 'Max OTP requests per mobile per hour', isPublic: 0 },
      { key: 'auth.max_failed_login_attempts', value: 5, desc: 'Lock account after consecutive failed password logins', isPublic: 0 },
      { key: 'auth.lockout_duration_minutes', value: 30, desc: 'Lockout duration in minutes', isPublic: 0 },
      { key: 'orders.offer_validity_hours', value: 72, desc: 'Default validity window for price offers', isPublic: 1 },
      { key: 'orders.bulk_min_devices', value: 5, desc: 'Minimum devices to classify as bulk order', isPublic: 1 },
      { key: 'orders.require_kyc_for_purchase', value: true, desc: 'Enforce verified KYC before purchase approval', isPublic: 1 },
      { key: 'orders.require_inspection_for_purchase', value: true, desc: 'Require checkpoint physical inspection before purchase approval', isPublic: 1 },
      { key: 'orders.require_final_offer_seller_approval', value: true, desc: 'Require explicit seller acceptance on post-inspection/revised final offers before purchase confirmation', isPublic: 1 },
      { key: 'orders.require_signed_docs_for_completion', value: true, desc: 'Require signed seller agreement/ownership documentation before order closure/completion', isPublic: 1 },
      {
        key: 'orders.lifecycle_states',
        value: [
          'DRAFT', 'SUBMITTED', 'KYC_PENDING', 'UNDER_INITIAL_REVIEW', 'ADDITIONAL_INFO_REQUIRED',
          'INITIAL_OFFER_GENERATED', 'AWAITING_SELLER_ACCEPTANCE', 'SELLER_ACCEPTED', 'SELLER_REJECTED',
          'DISPATCH_AUTHORIZED', 'IN_TRANSIT', 'RECEIVED', 'UNDER_INSPECTION',
          'FINAL_OFFER_GENERATED', 'AWAITING_FINAL_SELLER_APPROVAL',
          'PURCHASE_APPROVED', 'PURCHASE_COMPLETED', 'PAYMENT_PENDING', 'PAID',
          'CLOSED', 'CANCELLED', 'REJECTED', 'DISPUTED',
        ],
        desc: 'Configurable procurement order lifecycle state definitions',
        isPublic: 1,
      },
      { key: 'inspections.require_mandatory_qc_fields', value: true, desc: 'Require display, camera, network, and battery QC fields on inspection', isPublic: 1 },
      { key: 'devices.required_photo_categories', value: ['FRONT', 'BACK', 'LEFT_SIDE', 'RIGHT_SIDE', 'SCREEN_CONDITION', 'IMEI'], desc: 'Configurable required photograph categories per submitted device', isPublic: 1 },
      { key: 'devices.optional_photo_categories', value: ['BOX_LABEL', 'OTHER_DEFECTS'], desc: 'Optional photograph categories per submitted device', isPublic: 1 },
      { key: 'devices.enforce_required_photos_on_submit', value: false, desc: 'Require all configured device photo categories before order submission', isPublic: 1 },
      { key: 'retention.audit_logs_days', value: 2555, desc: '7-year statutory retention for audit logs', isPublic: 0 },
      { key: 'retention.otp_records_days', value: 30, desc: 'Retention days for expired OTP records', isPublic: 0 },
      { key: 'shipments.allow_seller_self_dispatch', value: true, desc: 'Allow sellers to enter self-dispatch courier tracking details', isPublic: 1 },
      { key: 'maps.provider', value: 'OPENSTREETMAP', desc: 'Configurable map/routing provider (OPENSTREETMAP, OSRM, GOOGLE_MAPS)', isPublic: 1 },
      { key: 'maps.enable_road_distance', value: true, desc: 'Enable server-side road distance calculation when routing endpoint or API key is configured', isPublic: 1 },
      { key: 'maps.default_country', value: 'India', desc: 'Default operating country for checkpoints and geocoding', isPublic: 1 },
      { key: 'checkpoints.assignment_require_capacity', value: true, desc: 'Exclude checkpoints at 100% daily capacity during assignment', isPublic: 1 },
    ];

    const insertSetting = db.prepare(`
      INSERT OR IGNORE INTO system_settings (setting_key, setting_value_json, description, is_public)
      VALUES (?, ?, ?, ?)
    `);
    for (const s of settings) {
      insertSetting.run(s.key, JSON.stringify(s.value), s.desc, s.isPublic);
    }

    // 4. Device Catalog (Brands, Models, Variants)
    const catalog = [
      {
        brand: 'Apple',
        slug: 'apple',
        sort: 1,
        models: [
          {
            name: 'iPhone 15 Pro',
            code: 'A2848',
            year: 2023,
            variants: [
              { ram: 8, storage: 128, color: 'Natural Titanium', price: 6800000 },
              { ram: 8, storage: 256, color: 'Natural Titanium', price: 7400000 },
            ],
          },
          {
            name: 'iPhone 14',
            code: 'A2882',
            year: 2022,
            variants: [
              { ram: 6, storage: 128, color: 'Midnight', price: 3600000 },
              { ram: 6, storage: 256, color: 'Starlight', price: 4100000 },
            ],
          },
        ],
      },
      {
        brand: 'Samsung',
        slug: 'samsung',
        sort: 2,
        models: [
          {
            name: 'Galaxy S24 Ultra',
            code: 'SM-S928B',
            year: 2024,
            variants: [
              { ram: 12, storage: 256, color: 'Titanium Gray', price: 6400000 },
              { ram: 12, storage: 512, color: 'Titanium Black', price: 7100000 },
            ],
          },
          {
            name: 'Galaxy A55 5G',
            code: 'SM-A556E',
            year: 2024,
            variants: [
              { ram: 8, storage: 128, color: 'Awesome Navy', price: 1950000 },
              { ram: 8, storage: 256, color: 'Awesome Iceblue', price: 2250000 },
            ],
          },
        ],
      },
      {
        brand: 'OnePlus',
        slug: 'oneplus',
        sort: 3,
        models: [
          {
            name: 'OnePlus 12',
            code: 'CPH2573',
            year: 2024,
            variants: [
              { ram: 12, storage: 256, color: 'Silky Black', price: 3700000 },
              { ram: 16, storage: 512, color: 'Flowy Emerald', price: 4200000 },
            ],
          },
        ],
      },
      {
        brand: 'Xiaomi',
        slug: 'xiaomi',
        sort: 4,
        models: [
          {
            name: 'Redmi Note 13 Pro 5G',
            code: '2312DRA50I',
            year: 2024,
            variants: [
              { ram: 8, storage: 128, color: 'Midnight Black', price: 1350000 },
              { ram: 8, storage: 256, color: 'Arctic White', price: 1500000 },
            ],
          },
        ],
      },
    ];

    const insertBrand = db.prepare(`
      INSERT OR IGNORE INTO brands (public_id, name, slug, sort_order)
      VALUES (?, ?, ?, ?)
    `);
    const getBrand = db.prepare('SELECT id FROM brands WHERE slug = ?');
    const insertModel = db.prepare(`
      INSERT OR IGNORE INTO device_models (public_id, brand_id, model_name, model_code, release_year)
      VALUES (?, ?, ?, ?, ?)
    `);
    const getModel = db.prepare('SELECT id FROM device_models WHERE brand_id = ? AND model_name = ?');
    const insertVariant = db.prepare(`
      INSERT OR IGNORE INTO device_variants (public_id, model_id, ram_gb, storage_gb, color, base_procurement_price_paise)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    for (const b of catalog) {
      insertBrand.run(generatePublicId('brd'), b.brand, b.slug, b.sort);
      const brandRow = getBrand.get(b.slug) as { id: number };
      for (const m of b.models) {
        insertModel.run(generatePublicId('mdl'), brandRow.id, m.name, m.code, m.year);
        const modelRow = getModel.get(brandRow.id, m.name) as { id: number };
        for (const v of m.variants) {
          insertVariant.run(generatePublicId('var'), modelRow.id, v.ram, v.storage, v.color, v.price);
        }
      }
    }

    // 5. Initial Checkpoints, Coordinates, Serviceability & Courier Partners
    const pincodeCoords = [
      { pincode: '560034', city: 'Bengaluru', state: 'Karnataka', lat: 12.9352, lng: 77.6245 },
      { pincode: '560001', city: 'Bengaluru', state: 'Karnataka', lat: 12.9716, lng: 77.5946 },
      { pincode: '560038', city: 'Bengaluru', state: 'Karnataka', lat: 12.9784, lng: 77.6408 },
      { pincode: '560102', city: 'Bengaluru', state: 'Karnataka', lat: 12.9121, lng: 77.6446 },
      { pincode: '560047', city: 'Bengaluru', state: 'Karnataka', lat: 12.9507, lng: 77.6193 },
      { pincode: '560095', city: 'Bengaluru', state: 'Karnataka', lat: 12.9310, lng: 77.6164 },
      { pincode: '110019', city: 'New Delhi', state: 'Delhi', lat: 28.5494, lng: 77.2519 },
      { pincode: '110001', city: 'New Delhi', state: 'Delhi', lat: 28.6304, lng: 77.2177 },
      { pincode: '122002', city: 'Gurugram', state: 'Haryana', lat: 28.4946, lng: 77.0895 },
      { pincode: '201301', city: 'Noida', state: 'Uttar Pradesh', lat: 28.5706, lng: 77.3272 },
      { pincode: '400093', city: 'Mumbai', state: 'Maharashtra', lat: 19.1136, lng: 72.8697 },
      { pincode: '400001', city: 'Mumbai', state: 'Maharashtra', lat: 18.9388, lng: 72.8354 },
      { pincode: '400053', city: 'Mumbai', state: 'Maharashtra', lat: 19.1364, lng: 72.8296 },
      { pincode: '400072', city: 'Mumbai', state: 'Maharashtra', lat: 19.1066, lng: 72.8878 },
      { pincode: '411001', city: 'Pune', state: 'Maharashtra', lat: 18.5204, lng: 73.8567 },
      { pincode: '500081', city: 'Hyderabad', state: 'Telangana', lat: 17.4486, lng: 78.3908 },
      { pincode: '600001', city: 'Chennai', state: 'Tamil Nadu', lat: 13.0827, lng: 80.2707 },
      { pincode: '700001', city: 'Kolkata', state: 'West Bengal', lat: 22.5726, lng: 88.3639 },
      { pincode: '380001', city: 'Ahmedabad', state: 'Gujarat', lat: 23.0225, lng: 72.5714 },
      { pincode: '302001', city: 'Jaipur', state: 'Rajasthan', lat: 26.9124, lng: 75.7873 },
    ];
    const insertPinCoord = db.prepare(`
      INSERT OR IGNORE INTO pincode_coordinates (pincode, city, state, district, latitude, longitude, source)
      VALUES (?, ?, ?, ?, ?, ?, 'POSTAL_MASTER')
    `);
    for (const p of pincodeCoords) {
      insertPinCoord.run(p.pincode, p.city, p.state, p.city, p.lat, p.lng);
    }

    const checkpointsData = [
      {
        code: 'BLR-HUB-01',
        name: 'Bengaluru Koramangala QC Hub',
        branchCompany: 'ReCom South India Operations Pvt Ltd',
        contactPerson: 'Arjun Menon',
        email: 'blr-hub@recom-procurement.local',
        line1: '80 Feet Road, 4th Block Koramangala',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560034',
        phone: '+918041234567',
        lat: 12.9352,
        lng: 77.6245,
        operatingHours: '10:00-19:00',
        instructions: 'Bring original government photo ID and unlock Find My / Google FRP before physical inspection.',
        servicePincodes: ['560034', '560001', '560038', '560102', '560047', '560095'],
      },
      {
        code: 'DEL-HUB-01',
        name: 'Delhi NCR Nehru Place Hub',
        branchCompany: 'ReCom North India Hub Services Pvt Ltd',
        contactPerson: 'Vikram Malhotra',
        email: 'del-hub@recom-procurement.local',
        line1: 'Plot 14, Nehru Place Commercial Complex',
        city: 'New Delhi',
        state: 'Delhi',
        pincode: '110019',
        phone: '+911141234567',
        lat: 28.5494,
        lng: 77.2519,
        operatingHours: '10:00-19:00',
        instructions: 'Report to Reception Desk B with order number; seal bulk parcels prior to drop-off.',
        servicePincodes: ['110019', '110001', '122002', '201301'],
      },
      {
        code: 'BOM-HUB-01',
        name: 'Mumbai Andheri East QC Hub',
        branchCompany: 'ReCom West Logistics & Inspection Center',
        contactPerson: 'Sneha Kulkarni',
        email: 'bom-hub@recom-procurement.local',
        line1: 'MIDC Central Road, Andheri East',
        city: 'Mumbai',
        state: 'Maharashtra',
        pincode: '400093',
        phone: '+912241234567',
        lat: 19.1136,
        lng: 72.8697,
        operatingHours: '09:30-18:30',
        instructions: 'Carry seller authorization letter for shop/bulk shipments exceeding 5 devices.',
        servicePincodes: ['400093', '400001', '400053', '400072'],
      },
    ];

    const insertCheckpoint = db.prepare(`
      INSERT OR IGNORE INTO checkpoints (
        public_id, code, name, branch_company, contact_person, email,
        address_line1, city, state, country, pincode, phone,
        latitude, longitude, operating_hours, operating_days_json, supported_devices_json,
        handling_charge_paise, instructions, status, is_active
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'India', ?, ?, ?, ?, ?, ?, ?, 0, ?, 'ACTIVE', 1)
    `);
    const getCheckpoint = db.prepare('SELECT id FROM checkpoints WHERE code = ?');
    const insertServiceability = db.prepare(`
      INSERT OR IGNORE INTO checkpoint_serviceability (checkpoint_id, pincode, city, state, pickup_supported, drop_supported, sla_days)
      VALUES (?, ?, ?, ?, 1, 1, 2)
    `);

    const cpIdsByCode = new Map<string, number>();
    for (const cp of checkpointsData) {
      insertCheckpoint.run(
        generatePublicId('chk'),
        cp.code,
        cp.name,
        cp.branchCompany,
        cp.contactPerson,
        cp.email,
        cp.line1,
        cp.city,
        cp.state,
        cp.pincode,
        cp.phone,
        cp.lat,
        cp.lng,
        cp.operatingHours,
        JSON.stringify(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']),
        JSON.stringify(['SMARTPHONE', 'FEATURE_PHONE', 'TABLET', 'BULK_PARCEL']),
        cp.instructions
      );
      const cpRow = getCheckpoint.get(cp.code) as { id: number };
      cpIdsByCode.set(cp.code, cpRow.id);
      for (const pin of cp.servicePincodes) {
        insertServiceability.run(cpRow.id, pin, cp.city, cp.state);
      }
    }

    const couriers = [
      {
        name: 'BlueDart Express',
        code: 'BLUEDART',
        template: 'https://www.bluedart.com/track/{awb}',
        contactPerson: 'Rohan Deshmukh',
        contactPhone: '+912239871100',
        contactEmail: 'enterprise-support@bluedart.example.in',
        statusMapping: {
          PU: 'PICKED_UP',
          IT: 'IN_TRANSIT',
          OFD: 'OUT_FOR_DELIVERY',
          DL: 'DELIVERED',
          EX: 'EXCEPTION',
          RTO: 'RETURNED',
        },
        pincodes: [
          { pincode: '560034', city: 'Bengaluru', state: 'Karnataka', days: 2 },
          { pincode: '560001', city: 'Bengaluru', state: 'Karnataka', days: 2 },
          { pincode: '110019', city: 'New Delhi', state: 'Delhi', days: 2 },
          { pincode: '400093', city: 'Mumbai', state: 'Maharashtra', days: 2 },
          { pincode: '400001', city: 'Mumbai', state: 'Maharashtra', days: 2 },
        ],
      },
      {
        name: 'Delhivery Surface & Air',
        code: 'DELHIVERY',
        template: 'https://www.delhivery.com/track/package/{awb}',
        contactPerson: 'Neha Verma',
        contactPhone: '+911244718900',
        contactEmail: 'b2b-care@delhivery.example.in',
        statusMapping: {
          Manifested: 'AWAITING_DISPATCH',
          'In Transit': 'IN_TRANSIT',
          'Out For Delivery': 'OUT_FOR_DELIVERY',
          Delivered: 'DELIVERED',
          Undelivered: 'EXCEPTION',
          Returned: 'RETURNED',
        },
        pincodes: [
          { pincode: '560034', city: 'Bengaluru', state: 'Karnataka', days: 3 },
          { pincode: '560038', city: 'Bengaluru', state: 'Karnataka', days: 3 },
          { pincode: '560102', city: 'Bengaluru', state: 'Karnataka', days: 3 },
          { pincode: '110019', city: 'New Delhi', state: 'Delhi', days: 2 },
          { pincode: '122002', city: 'Gurugram', state: 'Haryana', days: 2 },
          { pincode: '201301', city: 'Noida', state: 'Uttar Pradesh', days: 2 },
          { pincode: '400093', city: 'Mumbai', state: 'Maharashtra', days: 2 },
        ],
      },
      {
        name: 'Shadowfax Reverse Logistics',
        code: 'SHADOWFAX',
        template: 'https://tracker.shadowfax.in/#/track/{awb}',
        contactPerson: 'Karan Bedi',
        contactPhone: '+918049001200',
        contactEmail: 'reverse-ops@shadowfax.example.in',
        statusMapping: {
          PICKED: 'PICKED_UP',
          IN_HUB: 'IN_TRANSIT',
          OFD: 'OUT_FOR_DELIVERY',
          DELIVERED: 'DELIVERED',
          DAMAGED: 'LOST_DAMAGED',
        },
        pincodes: [
          { pincode: '560034', city: 'Bengaluru', state: 'Karnataka', days: 1 },
          { pincode: '560001', city: 'Bengaluru', state: 'Karnataka', days: 1 },
          { pincode: '110001', city: 'New Delhi', state: 'Delhi', days: 2 },
          { pincode: '400053', city: 'Mumbai', state: 'Maharashtra', days: 2 },
        ],
      },
    ];
    const insertCourier = db.prepare(`
      INSERT OR IGNORE INTO courier_partners (
        public_id, name, code, api_provider, tracking_url_template,
        contact_person, contact_phone, contact_email,
        supports_pickup, supports_self_ship, supports_api_booking, status_mapping_json
      )
      VALUES (?, ?, ?, 'WEBHOOK_CONFIGURABLE', ?, ?, ?, ?, 1, 1, 0, ?)
    `);
    const getCourier = db.prepare('SELECT id FROM courier_partners WHERE code = ?');
    const insertCourierPin = db.prepare(`
      INSERT OR IGNORE INTO courier_serviceability (
        courier_partner_id, pincode, city, state, pickup_supported, delivery_supported, estimated_days
      )
      VALUES (?, ?, ?, ?, 1, 1, ?)
    `);
    const linkCpCourier = db.prepare(`
      INSERT OR IGNORE INTO checkpoint_courier_partners (checkpoint_id, courier_partner_id, priority, is_active)
      VALUES (?, ?, ?, 1)
    `);

    for (const c of couriers) {
      insertCourier.run(
        generatePublicId('cur'),
        c.name,
        c.code,
        c.template,
        c.contactPerson,
        c.contactPhone,
        c.contactEmail,
        JSON.stringify(c.statusMapping)
      );
      const curRow = getCourier.get(c.code) as { id: number };
      for (const pin of c.pincodes) {
        insertCourierPin.run(curRow.id, pin.pincode, pin.city, pin.state, pin.days);
      }
      let prio = 1;
      for (const cpId of cpIdsByCode.values()) {
        linkCpCourier.run(cpId, curRow.id, prio++);
      }
    }

    // 6. Document Templates (9 Canonical Legal Document Types + KYC Consent)
    const templates = [
      {
        code: 'SELLER_DECLARATION_V1',
        title: 'Seller Ownership & Non-Encumbrance Declaration',
        category: 'SELLER_DECLARATION',
        stage: 'PRE_PURCHASE_CONFIRMATION',
        requiresSellerSig: 1,
        requiresAdminSig: 0,
        mandatoryFields: ['seller_name', 'seller_id', 'seller_address', 'seller_mobile', 'order_id', 'imei_1'],
        body: [
          'SELLER OWNERSHIP & NON-ENCUMBRANCE DECLARATION',
          'Document Ref: {{document_number}} | Order Ref: {{order_id}} | Date: {{generated_at}}',
          '',
          'I/We, {{seller_name}} (Seller ID: {{seller_id}}, Mobile: {{seller_mobile}}), residing/operating at {{seller_address}}, solemnly declare and affirm as follows:',
          '',
          '1. Lawful Ownership: I/We am/are the sole, rightful, and absolute owner(s) of the pre-owned mobile device(s) detailed below, totaling {{quantity}} unit(s), submitted under Order {{order_id}}.',
          '2. Free from Encumbrance & Blacklist: None of the listed device(s) are stolen, lost, financed/EMIs unpaid, reported to CEIR/police, or subject to any third-party lien, iCloud/FRP lock, or legal dispute.',
          '3. Device Particulars:',
          '{{#devices}}{{index}}. {{device_brand}} {{device_model}} ({{device_variant}}) | IMEI 1: {{imei_1}} | IMEI 2: {{imei_2}} | Serial: {{serial_number}} | Condition: {{device_condition}} | Value: {{device_price}}{{/devices}}',
          '4. Indemnification: I/We understand that any misrepresentation regarding provenance or IMEI authenticity shall render me/us liable under applicable Indian law.',
        ].join('\n'),
      },
      {
        code: 'SELLER_INDEMNITY_V1',
        title: 'Seller Indemnity Bond & Title Transfer Voucher',
        category: 'SELLER_INDEMNITY_VOUCHER',
        stage: 'PRE_PURCHASE_COMPLETION',
        requiresSellerSig: 1,
        requiresAdminSig: 1,
        mandatoryFields: ['seller_name', 'seller_id', 'seller_address', 'order_id', 'purchase_amount', 'amount_in_words', 'imei_1'],
        body: [
          'SELLER INDEMNITY VOUCHER',
          'Voucher No: {{document_number}} | Order Ref: {{order_id}} | Purchase Ref: {{purchase_number}}',
          '',
          'Executed by {{seller_name}} (Seller ID: {{seller_id}}, Mobile: {{seller_mobile}}, Address: {{seller_address}}) in favour of ReCom Procurement Core Pvt. Ltd.',
          '',
          'In consideration of the agreed purchase consideration of {{purchase_amount}} ({{amount_in_words}}) for {{quantity}} pre-owned mobile device(s):',
          '{{#devices}}- {{device_brand}} {{device_model}} ({{device_variant}}), IMEI 1: {{imei_1}}, IMEI 2: {{imei_2}}, Condition: {{device_condition}}, Approved Value: {{device_price}}{{/devices}}',
          '',
          'The Seller hereby irrevocably indemnifies and holds harmless the Buyer against all claims, seizures, law-enforcement notices, carrier blocks, or ownership disputes arising prior to {{purchase_date}}.',
        ].join('\n'),
      },
      {
        code: 'SELLER_AGREEMENT_V1',
        title: 'Used Mobile Device Sale & Procurement Agreement',
        category: 'SELLER_AGREEMENT',
        stage: 'PRE_PURCHASE_CONFIRMATION',
        requiresSellerSig: 1,
        requiresAdminSig: 1,
        mandatoryFields: ['seller_name', 'seller_id', 'seller_mobile', 'order_id', 'quantity', 'purchase_amount'],
        body: [
          'SELLER AGREEMENT AND TERMS',
          'Agreement No: {{document_number}} | Order Ref: {{order_id}} | Effective Date: {{generated_at}}',
          '',
          'Between {{seller_name}} (Seller ID: {{seller_id}}, Mobile: {{seller_mobile}}, Address: {{seller_address}}) ("Seller") and ReCom Procurement Core Pvt. Ltd. ("Buyer").',
          '',
          '1. Scope of Sale: Seller agrees to sell and transfer full unencumbered title of {{quantity}} device(s) for {{purchase_amount}} ({{amount_in_words}}).',
          '2. Inspection & Final Valuation: Final procurement settlement is subject to physical inspection verification at {{checkpoint_name}}.',
          '3. Device Schedule:',
          '{{#devices}}{{index}}. {{device_brand}} {{device_model}} ({{device_variant}}) | IMEI 1: {{imei_1}} | Condition: {{device_condition}} | Amount: {{device_price}}{{/devices}}',
        ].join('\n'),
      },
      {
        code: 'DELIVERY_CHALLAN_V1',
        title: 'Authorized Device Transit Delivery Challan',
        category: 'DELIVERY_CHALLAN',
        stage: 'DISPATCH_AUTHORIZED',
        requiresSellerSig: 0,
        requiresAdminSig: 0,
        mandatoryFields: ['seller_name', 'seller_address', 'order_id', 'checkpoint_name', 'quantity'],
        body: [
          'DELIVERY CHALLAN (NOT FOR RETAIL SALE)',
          'Challan No: {{document_number}} | Order Ref: {{order_id}} | Shipment Ref: {{shipment_number}}',
          '',
          'Consignor (Seller): {{seller_name}} ({{seller_id}}), {{seller_address}}, Contact: {{seller_mobile}}',
          'Consignee (Receiving Checkpoint): {{checkpoint_name}}',
          'Courier Partner: {{courier_name}} | AWB / Tracking: {{awb_number}}',
          '',
          'Authorized Dispatch Schedule ({{quantity}} device(s)):',
          '{{#devices}}{{index}}. {{device_brand}} {{device_model}} ({{device_variant}}) | IMEI 1: {{imei_1}} | Declared Condition: {{device_condition}}{{/devices}}',
        ].join('\n'),
      },
      {
        code: 'DEVICE_RECEIVING_REPORT_V1',
        title: 'Checkpoint Physical Device Receiving Report',
        category: 'DEVICE_RECEIVING_REPORT',
        stage: 'PHYSICAL_RECEIPT',
        requiresSellerSig: 0,
        requiresAdminSig: 1,
        mandatoryFields: ['order_id', 'seller_name', 'checkpoint_name', 'quantity'],
        body: [
          'CHECKPOINT DEVICE RECEIVING REPORT',
          'Report Document No: {{document_number}} | Receiving Report Ref: {{receiving_report_number}}',
          'Order Ref: {{order_id}} | Shipment Ref: {{shipment_number}} | Checkpoint: {{checkpoint_name}}',
          'Seller: {{seller_name}} ({{seller_id}}) | Received Count: {{received_count}} | Expected: {{quantity}} | Shortages: {{shortage_count}}',
          '',
          'Received Device Inventory:',
          '{{#devices}}{{index}}. {{device_brand}} {{device_model}} ({{device_variant}}) | IMEI 1: {{imei_1}} | IMEI 2: {{imei_2}} | Condition: {{device_condition}}{{/devices}}',
        ].join('\n'),
      },
      {
        code: 'PURCHASE_RECEIPT_V1',
        title: 'Official Procurement Purchase Receipt',
        category: 'PURCHASE_RECEIPT',
        stage: 'PURCHASE_CONFIRMED',
        requiresSellerSig: 1,
        requiresAdminSig: 1,
        mandatoryFields: ['seller_name', 'seller_id', 'order_id', 'purchase_number', 'purchase_date', 'purchase_amount', 'amount_in_words', 'imei_1'],
        body: [
          'OFFICIAL PURCHASE RECEIPT',
          'Receipt No: {{document_number}} | Purchase Ref: {{purchase_number}} | Order Ref: {{order_id}}',
          'Purchase Date: {{purchase_date}} | Receiving Checkpoint: {{checkpoint_name}}',
          'Purchased From: {{seller_name}} (Seller ID: {{seller_id}}, Mobile: {{seller_mobile}})',
          'Address: {{seller_address}}',
          '',
          'Purchased Device Particulars ({{quantity}} item(s)):',
          '{{#devices}}{{index}}. {{device_brand}} {{device_model}} ({{device_variant}}) | IMEI 1: {{imei_1}} | IMEI 2: {{imei_2}} | Condition: {{device_condition}} | Net Payable: {{device_price}}{{/devices}}',
          '',
          'Total Approved Purchase Amount: {{purchase_amount}}',
          'Amount in Words: {{amount_in_words}}',
        ].join('\n'),
      },
      {
        code: 'PAYMENT_RECEIPT_V1',
        title: 'Seller Settlement & Payment Receipt',
        category: 'PAYMENT_RECEIPT',
        stage: 'PAYMENT_RECORDED',
        requiresSellerSig: 0,
        requiresAdminSig: 1,
        mandatoryFields: ['seller_name', 'seller_id', 'order_id', 'payment_reference', 'payment_date', 'purchase_amount', 'amount_in_words'],
        body: [
          'PAYMENT RECEIPT & SETTLEMENT ADVICE',
          'Receipt No: {{document_number}} | Payment Ref: {{payment_reference}} | Payment Date: {{payment_date}}',
          'Order Ref: {{order_id}} | Purchase Ref: {{purchase_number}}',
          '',
          'Paid To: {{seller_name}} (Seller ID: {{seller_id}}, Mobile: {{seller_mobile}})',
          'Payment Mode: {{payment_mode}} | Bank / UTR: {{utr_number}} | Masked Account: {{bank_account_masked}}',
          'Settled Amount: {{purchase_amount}} ({{amount_in_words}})',
          '',
          'Covered Devices ({{quantity}} unit(s)):',
          '{{#devices}}{{index}}. {{device_brand}} {{device_model}} ({{device_variant}}) | IMEI 1: {{imei_1}} | Amount: {{device_price}}{{/devices}}',
        ].join('\n'),
      },
      {
        code: 'FINAL_TRANSACTION_STATEMENT_V1',
        title: 'Final Procurement Transaction Statement',
        category: 'FINAL_TRANSACTION_STATEMENT',
        stage: 'ORDER_COMPLETED',
        requiresSellerSig: 0,
        requiresAdminSig: 1,
        mandatoryFields: ['seller_name', 'seller_id', 'order_id', 'purchase_amount', 'amount_in_words'],
        body: [
          'FINAL TRANSACTION STATEMENT',
          'Statement No: {{document_number}} | Order Ref: {{order_id}} | Purchase Ref: {{purchase_number}}',
          'Seller: {{seller_name}} ({{seller_id}}) | Mobile: {{seller_mobile}} | Checkpoint: {{checkpoint_name}}',
          'Payment Reference: {{payment_reference}} | Payment Date: {{payment_date}}',
          '',
          'Summary of Procured Devices ({{quantity}} unit(s)):',
          '{{#devices}}{{index}}. {{device_brand}} {{device_model}} ({{device_variant}}) | IMEI 1: {{imei_1}} | Condition: {{device_condition}} | Final Value: {{device_price}}{{/devices}}',
          '',
          'Net Settled Transaction Value: {{purchase_amount}}',
          'Amount in Words: {{amount_in_words}}',
        ].join('\n'),
      },
      {
        code: 'DEVICE_RETURN_ACK_V1',
        title: 'Rejected Device Return Acknowledgement',
        category: 'DEVICE_RETURN_ACKNOWLEDGEMENT',
        stage: 'DEVICE_RETURNED',
        requiresSellerSig: 1,
        requiresAdminSig: 1,
        mandatoryFields: ['seller_name', 'seller_id', 'order_id', 'imei_1'],
        body: [
          'DEVICE RETURN ACKNOWLEDGEMENT',
          'Acknowledgement No: {{document_number}} | Order Ref: {{order_id}}',
          'Returned To: {{seller_name}} (Seller ID: {{seller_id}}, Mobile: {{seller_mobile}})',
          'Delivery Address: {{seller_address}}',
          'Return Courier: {{return_courier_name}} | Return AWB: {{return_awb_number}}',
          '',
          'Returned Device Details:',
          '{{#devices}}{{index}}. {{device_brand}} {{device_model}} ({{device_variant}}) | IMEI 1: {{imei_1}} | Rejection Reason: {{rejection_reason}}{{/devices}}',
        ].join('\n'),
      },
      {
        code: 'DEVICE_OWNERSHIP_DECL_V1',
        title: 'Device Ownership & Non-Encumbrance Declaration (Legacy Alias)',
        category: 'DEVICE_OWNERSHIP_DECLARATION',
        stage: 'MANUAL',
        requiresSellerSig: 1,
        requiresAdminSig: 0,
        mandatoryFields: ['seller_name', 'order_id'],
        body: 'OWNERSHIP DECLARATION\nDocument No: {{document_number}}\nOrder Ref: {{order_id}}\nSeller: {{seller_name}}\nDevices & IMEIs: {{deviceSummary}}\n\nI declare that all submitted devices are legally owned and free of theft/lien.',
      },
      {
        code: 'KYC_CONSENT_V1',
        title: 'Authorized Identity Verification Consent Record',
        category: 'KYC_CONSENT',
        stage: 'MANUAL',
        requiresSellerSig: 1,
        requiresAdminSig: 0,
        mandatoryFields: ['seller_name'],
        body: 'KYC CONSENT RECORD\nDocument No: {{document_number}}\nSeller: {{seller_name}}\nVerification Method: {{kycMethod}}\nConsent Timestamp: {{generated_at}}',
      },
    ];

    const insertTemplate = db.prepare(`
      INSERT OR IGNORE INTO document_templates (
        public_id, template_code, title, template_name, document_category, version, version_label,
        effective_date, status, source_format, body_template, mandatory_fields_json, detected_variables_json,
        applicable_stage, requires_seller_signature, requires_admin_signature
      ) VALUES (?, ?, ?, ?, ?, 1, 'v1.0', date('now'), 'ACTIVE', 'TEXT', ?, ?, ?, ?, ?, ?)
    `);
    for (const t of templates) {
      const vars = Array.from(new Set(Array.from(t.body.matchAll(/\{\{([a-zA-Z0-9_]+)\}\}/g)).map((m) => m[1])));
      insertTemplate.run(
        generatePublicId('tpl'),
        t.code,
        t.title,
        t.title,
        t.category,
        t.body,
        JSON.stringify(t.mandatoryFields),
        JSON.stringify(vars),
        t.stage,
        t.requiresSellerSig,
        t.requiresAdminSig
      );
    }

    // 7. Default Pricing Rules (Condition, Repair & Battery Deductions)
    const pricingRules = [
      { type: 'CONDITION_GRADE', key: 'GRADE_A_MINT', label: 'Grade A (Mint Condition)', dtype: 'PERCENT', val: 8 },
      { type: 'CONDITION_GRADE', key: 'GRADE_B_GOOD', label: 'Grade B (Good Condition)', dtype: 'PERCENT', val: 22 },
      { type: 'CONDITION_GRADE', key: 'GRADE_C_FAIR', label: 'Grade C (Fair Condition)', dtype: 'PERCENT', val: 40 },
      { type: 'CONDITION_GRADE', key: 'GRADE_D_DAMAGED', label: 'Grade D (Damaged Condition)', dtype: 'PERCENT', val: 65 },
      { type: 'REPAIR_DEDUCTION', key: 'CRACKED_DISPLAY', label: 'Cracked / Damaged OLED Display', dtype: 'FLAT_PAISE', val: 450000 },
      { type: 'REPAIR_DEDUCTION', key: 'CAMERA_MODULE_FAULT', label: 'Rear / Front Camera Fault', dtype: 'FLAT_PAISE', val: 280000 },
      { type: 'REPAIR_DEDUCTION', key: 'NETWORK_BASEBAND_FAULT', label: 'SIM / Baseband Network Issue', dtype: 'FLAT_PAISE', val: 320000 },
      { type: 'BATTERY_DEDUCTION', key: 'BATTERY_BELOW_80', label: 'Battery Health Below 80%', dtype: 'FLAT_PAISE', val: 180000 },
      { type: 'BATTERY_DEDUCTION', key: 'BATTERY_80_TO_85', label: 'Battery Health 80% - 85%', dtype: 'FLAT_PAISE', val: 90000 },
    ];
    const insertPricingRule = db.prepare(`
      INSERT OR IGNORE INTO pricing_rules (public_id, rule_type, rule_key, label, deduction_type, deduction_value)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    for (const pr of pricingRules) {
      insertPricingRule.run(generatePublicId('prl'), pr.type, pr.key, pr.label, pr.dtype, pr.val);
    }
  });

  runSeed();
}
