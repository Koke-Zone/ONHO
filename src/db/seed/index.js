/**
 * Seed the database with the content crawled from 1homeoffice.com plus settings,
 * plans, notification templates and (optionally) demo data.
 *   node src/db/seed            → content + settings (idempotent for empty DB)
 *   node src/db/seed --demo     → also creates a demo customer with passes, bookings, mailbox
 *   node src/db/seed --reset    → wipes all tables first (DANGER: development only)
 */
require('dotenv').config({ quiet: true });
const path = require('path');
const { knex, insert, setSetting, nowIso } = require('..');
const { hash } = require('../../lib/auth');
const { DateTime } = require('luxon');
const templates = require('./templates');

const data = (f) => require(path.join(__dirname, 'data', f));
const J = (v) => JSON.stringify(v ?? null);
const NS = 'https://6389585.app.netsuite.com/c.6389585';

const SETTINGS = {
  site: {
    name: '1HomeOffice', tagline: 'Be Calm. Be Focused.', phone: '(800) 860-6947', phone_href: 'tel:+18008606947',
    email: 'info@1homeoffice.com', address: '245 8th Avenue, New York, NY 10011', address_short: '245 8th Avenue, Chelsea, NYC',
    maps_url: 'https://www.google.com/maps/place/1HomeOffice/@40.7449348,-73.9990877,17z',
    directions_url: 'https://maps.google.com?saddr=Current+Location&daddr=40.744928,-73.999054',
    map_embed: 'https://www.google.com/maps?q=1HomeOffice,245+8th+Ave+New+York,NY&z=16&output=embed',
    whatsapp: 'https://wa.me/19179928558', review_url: 'https://g.page/r/CTxqNJD9EL7aEBM/review', established: '1990',
    tour_url: 'https://my.matterport.com/show/?m=G5KEkombKJr',
    social: { instagram: 'https://www.instagram.com/the1homeoffice', facebook: 'https://www.facebook.com/The1HomeOffice', youtube: 'https://www.youtube.com/@1homeoffice', linkedin: 'https://www.linkedin.com/company/1homeoffice/', tiktok: 'https://www.tiktok.com/@1homeoffice', yelp: 'https://www.yelp.com/biz/1homeoffice-new-york' },
    footer_blurb: "Stay connected with us and see what we're creating every day. From behind-the-scenes moments at 1HomeOffice to updates on our latest offerings, follow us for updates, offers, new products, and real customer stories.",
    newsletter_text: 'Sign up to our newsletter for all the latest news and our exclusive promotions.',
  },
  branding: {
    primary: '#F7980D', primary_dark: '#C97A06', grey: '#919497', ink: '#1E1F22', cream: '#FBF6EE', sand: '#F3EBDF',
    logo_url: 'https://6389585.app.netsuite.com/core/media/media.nl?id=217152&c=6389585&h=-YpbzBAdFZlGAI9uyRgy7ZFoI4InMTtYjhZMtE02Uk3O-7BQ',
    footer_logo_url: NS + '/images/footer-logo.png',
    payment_icons_url: 'https://6389585.app.netsuite.com/core/media/media.nl?id=234023&c=6389585&h=-rLNYpc4qtRBwuv-25zTC6B4ZCAr8107-gQH9SvQP-XWHrAH',
  },
  announcements: [
    { text: 'Exceptional Space, Exclusive Value: Limited-Time Pricing on Event Venue Rentals!', url: '/inquire?type=event' },
    { text: 'Become A Print Preferred Member – Start Saving Big!', url: '/copy' },
    { text: 'Chelsea-Local Advantage: Secure your New Mailbox Today and Save Up to 20%', url: '/mailboxes' },
  ],
  booking: {
    hours: { mon: ['08:00', '20:00'], tue: ['08:00', '20:00'], wed: ['08:00', '20:00'], thu: ['08:00', '20:00'], fri: ['08:00', '20:00'], sat: null, sun: null },
    slot_minutes: 30, min_notice_minutes: 60, max_advance_days: 90, cancel_window_hours: 48,
    meeting_min_hours_paid: 2, meeting_min_hours_pass: 1, meeting_hourly_rate: 85, payment_hold_minutes: 30,
    event_deposit_pct: 20, event_balance_due_hours: 72,
  },
  tax: { rate: 8.875, label: 'NY sales tax', services_taxable: false },
  // Only the $0.25–$3.50 per-page range is published; the matrix below is a starting point for staff to adjust.
  copy_pricing: {
    base: { '8.5 x 11|Black&White': 0.25, '8.5 x 11|Color': 1.0, '8.5 x 14|Black&White': 0.35, '8.5 x 14|Color': 1.25, '11 x 17|Black&White': 0.5, '11 x 17|Color': 2.0 },
    paper_multiplier: { '24 gsm Basic': 1, '24 gsm Standard': 1.1, '24 gsm Card': 1.5, '28 gsm Basic': 1.1, '28 gsm Standard': 1.2, '28 gsm Card': 1.6 },
    double_side_multiplier: 1.8, punch_fee_per_page: { 'No Punch Hole': 0, '2 Punch Holes': 0.05, '3 Punch Holes': 0.05 },
    min_price: 0.25, max_price: 3.5, service_fee: 1.0,
  },
  notifications: { admin_emails: ['info@1homeoffice.com'], admin_sms: [] },
  resources: [
    'Jabra AV System', 'Complimentary Beverages', 'Handcrafted Furnishings', 'Copy & Print Services', 'Motorized Blackout Shades', 'Prayer Spaces',
    'Close to Public Transit', 'Concierge Services', 'Shower Facilities', 'Mailbox Facility', 'Business Logistics', 'Whiteboard', 'Sound-proof Rooms',
    'Epson PowerLite Projector', 'Philips Hue Smart Lighting', 'Customizable Climate Control', 'Rest/Sleep Areas',
  ],
  mailbox: { address_format: '245 8th Avenue, #{{box}}, New York, NY 10011', retention_note: '' },
  integrations: { trustindex_id: '6d156425516f442498261cd395e', google_analytics_id: '' },
};

const MENUS = {
  header: [
    { label: 'Home', url: '/' },
    { label: 'Copy', url: '/copy' },
    { label: 'Design', url: '/design' },
    { label: 'Printed Posters', url: '/printed-poster', children: [{ label: 'Printed Posters', url: '/printed-poster' }, { label: 'Matte Prints & Postcards', url: '/office/prints' }, { label: 'Portfolio', url: '/portfolio' }] },
    { label: 'Office Retail', url: '/office-retail', children: [{ label: 'All Products', url: '/office' }, { label: 'Boxes', url: '/office/boxes' }, { label: 'Envelopes', url: '/office/envelopes' }, { label: 'Tapes', url: '/office/tapes' }, { label: 'Bubble Wraps', url: '/office/bubble-wraps' }, { label: 'Tubes', url: '/office/tubes' }, { label: 'Paper Ream', url: '/office/paper-ream' }, { label: 'Poly Mailer Envelopes', url: '/office/poly-mailer-envelopes' }] },
    { label: 'Pack & Ship', url: '/pack-ship', children: [{ label: 'Pack & Ship', url: '/pack-ship' }, { label: 'Art Packaging & Shipping', url: '/art-packaging-shipping' }, { label: 'Shipping Options', url: '/shipping-options' }, { label: 'Dim Weight & Dim Pricing', url: '/dim-weight-dim-pricing' }, { label: 'Professional Packing Services', url: '/professional-packaging-services' }, { label: 'Packing Materials & Guidelines', url: '/packing-materials-guidelines' }] },
    { label: 'Mailboxes', url: '/mailboxes', children: [{ label: 'All Mailboxes', url: '/mailboxes' }, { label: 'Personal Mailboxes', url: '/personal-mailboxes' }, { label: 'Business Mailboxes', url: '/business-mailboxes' }] },
    { label: 'Inspired Spaces', url: '/inspired', children: [{ label: 'Inspired Spaces', url: '/inspired' }, { label: 'Day Passes', url: '/plans/daypass' }, { label: 'Meeting Passes', url: '/plans/meetingpass' }, { label: 'All Rooms & Alcoves', url: '/spaces' }, { label: 'Event Inquiry', url: '/inquire?type=event' }] },
  ],
  footer_info: [
    { label: 'About Us', url: '/about-us' }, { label: 'Portfolio', url: '/portfolio' }, { label: 'Contact Us', url: '/contact-us' }, { label: 'Spaces Policy', url: '/spaces-policy' },
    { label: 'Privacy Policy', url: '/privacy-policy' }, { label: 'Shipping Policy', url: '/shipping-policy' }, { label: 'Returns Policy', url: '/return-policy' },
  ],
  footer_service: [
    { label: 'Copy', url: '/copy' }, { label: 'Design', url: '/design' }, { label: 'Custom Print Posters', url: '/printed-poster' }, { label: 'Office Retail', url: '/office-retail' },
    { label: 'Pack & Ship', url: '/pack-ship' }, { label: 'Mailboxes', url: '/mailboxes' }, { label: 'Inspired Spaces', url: '/inspired' },
  ],
};

const CATEGORIES = [
  ['boxes', 'Boxes', NS + '/images/2-3.webp', 'Corrugated shipping boxes and cubes in every common size.'],
  ['envelopes', 'Envelopes', NS + '/images/6-3.webp', 'Kraft, padded and security envelopes for documents and small items.'],
  ['tapes', 'Tapes', NS + '/images/1-4.webp', 'Ultra-thick packaging tape with dispensers.'],
  ['bubble-wraps', 'Bubble Wraps', NS + '/images/5-4.webp', 'Small and large bubble rolls for cushioning fragile items.'],
  ['tubes', 'Tubes', NS + '/images/3-4.webp', 'Mailing tubes for posters, plans and artwork.'],
  ['paper-ream', 'Paper Ream', NS + '/images/resized_image_2.png', 'Letter-size copy paper.'],
  ['poly-mailer-envelopes', 'Poly Mailer Envelopes', NS + '/images/resized_image.png', 'Lightweight, water-resistant poly mailers.'],
  ['prints', 'Matte Prints & Postcards', NS + '/images/Christmas-PDP-Images/Gifting-easier.png', 'Matted NYC art prints and photo postcards, printed in Chelsea.'],
];

// Passes & mailbox plans — prices from the live catalog API (Dec 1, 2026) and the Spaces Policy.
const P = (code, kind, category, name, unit, units, price, extra = {}) => ({ code, kind, category, name, unit, units, price, ...extra });
const PLANS = [
  P('WKSP-WKST-1PACK-1 DAY-REV', 'pass', 'workstation', 'Day Pass', 'day', 1, 60, { hours_per_unit: 8, tagline: 'One 8-hour day at a shared workstation.' }),
  P('WKSP-WKST-FULLDAY-12HR', 'pass', 'workstation', 'Full Day Pass', 'day', 1, 80, { hours_per_unit: 12, tagline: 'The full 12-hour day, 8:00 AM – 8:00 PM.' }),
  P('WKSP-WKST-5PACK-5DAYS-REV', 'pass', 'workstation', '5 Day Pass', 'day', 5, 270, { hours_per_unit: 8, compare_at_price: 300, is_transferable: true, badge: 'Save $30', tagline: 'Five 8-hour days — $54 a day.' }),
  P('WKSP-WKST-10PACK-10DAYS-REV', 'pass', 'workstation', '10 Day Pass', 'day', 10, 500, { hours_per_unit: 8, compare_at_price: 600, is_transferable: true, badge: 'Save $100', tagline: 'Ten 8-hour days — $50 a day.' }),
  P('WKSP-WKST-20PACK-20DAYS-REV', 'pass', 'workstation', '20 Day Pass', 'day', 20, 800, { hours_per_unit: 8, compare_at_price: 1200, is_transferable: true, badge: 'Best Value', tagline: 'Twenty 8-hour days — $40 a day.' }),
  P('WKSP-ALCV-1PACK-1DAY-REV', 'pass', 'alcove', 'Day Pass', 'day', 1, 90, { hours_per_unit: 8, tagline: 'One 8-hour day in a private alcove (you + 1 guest).' }),
  P('WKSP-ALCV-FULLDAY-12HR', 'pass', 'alcove', 'Full Day Pass', 'day', 1, 110, { hours_per_unit: 12, tagline: 'The full 12-hour day, 8:00 AM – 8:00 PM.' }),
  P('WKSP-ALCV-5PACK-5DAYS-REV', 'pass', 'alcove', '5 Day Pass', 'day', 5, 400, { hours_per_unit: 8, compare_at_price: 450, is_transferable: true, badge: 'Save $50', tagline: 'Five 8-hour days — $80 a day.' }),
  P('WKSP-ALCV-10PACK-10DAYS-REV', 'pass', 'alcove', '10 Day Pass', 'day', 10, 750, { hours_per_unit: 8, compare_at_price: 900, is_transferable: true, badge: 'Save $150', tagline: 'Ten 8-hour days — $75 a day.' }),
  P('WKSP-ALCV-20PACK-20DAYS-REV', 'pass', 'alcove', '20 Day Pass', 'day', 20, 1200, { hours_per_unit: 8, compare_at_price: 1800, is_transferable: true, badge: 'Best Value', tagline: 'Twenty 8-hour days — $60 a day.' }),
  P('WKSP-CFRM-0PACK-1HOUR-REV', 'pass', 'meeting', 'Hourly', 'hour', 1, 85, { is_pay_as_you_go: true, tagline: 'Standard rate, per hour. Two-hour minimum per booking.' }),
  P('WKSP-CFRM-1PACK-4HOUR-REV', 'pass', 'meeting', 'Pack 1', 'hour', 4, 300, { compare_at_price: 340, is_transferable: true, badge: 'Save $40', tagline: 'Four hours of meeting room access, ideal for quick discussions, interviews, and focused working sessions.' }),
  P('WKSP-CFRM-2PACK-8HOUR-REV', 'pass', 'meeting', 'Pack 2', 'hour', 8, 550, { compare_at_price: 680, is_transferable: true, badge: 'Save $130', tagline: 'Eight hours of meeting room access, a full day for presentations, workshops, and consecutive sessions.' }),
  P('WKSP-CFRM-3PACK-12HOUR-REV', 'pass', 'meeting', 'Pack 3', 'hour', 12, 750, { compare_at_price: 1020, is_transferable: true, badge: 'Save $270', tagline: 'Twelve hours of meeting room access for extended sessions, longer agendas, and regularly recurring meetings.' }),
  P('WKSP-CFRM-4PACK-16HOUR-REV', 'pass', 'meeting', 'Pack 4', 'hour', 16, 950, { compare_at_price: 1360, is_transferable: true, badge: 'Save $410', tagline: 'Sixteen hours of meeting room access built for ongoing projects, workshops, and frequent team sessions.' }),
  P('WKSP-CFRM-5PACK-20HOUR-REV', 'pass', 'meeting', 'Pack 5', 'hour', 20, 1000, { compare_at_price: 1700, is_transferable: true, badge: 'Save $700', tagline: 'Twenty hours of meeting room access, maximum flexibility for extended projects and regular team meetings.' }),
  P('MBOX-PERSONAL-3M', 'mailbox', 'mailbox_personal', '3 Months', 'month', 3, 165, { compare_at_price: 180, setup_fee: 25, tagline: 'Balanced plan for most users.' }),
  P('MBOX-PERSONAL-6M', 'mailbox', 'mailbox_personal', '6 Months', 'month', 6, 300, { compare_at_price: 400, setup_fee: 25, badge: 'Save $100', tagline: 'Save more with a longer term.' }),
  P('MBOX-PERSONAL-12M', 'mailbox', 'mailbox_personal', '12 Months', 'month', 12, 540, { compare_at_price: 650, setup_fee: 25, badge: 'Best Value', tagline: 'Best value for ongoing use.' }),
  P('MBOX-BUSINESS-3M', 'mailbox', 'mailbox_business', '3 Months', 'month', 3, 240, { compare_at_price: 300, tagline: 'Start with a quarter.' }),
  P('MBOX-BUSINESS-6M', 'mailbox', 'mailbox_business', '6 Months', 'month', 6, 420, { compare_at_price: 450, badge: 'Save $30', tagline: 'Half a year of business presence.' }),
  P('MBOX-BUSINESS-12M', 'mailbox', 'mailbox_business', '12 Months', 'month', 12, 696, { compare_at_price: 800, badge: 'Best Value', tagline: 'A full year — $58 a month.' }),
];

const MAILBOX_DESC = {
  mailbox_personal: 'Real NYC street address (not a P.O. Box) · USPS, UPS, FedEx, DHL & Amazon Hub accepted · secure receiving & storage · in-person pickup · keeps your home address private.',
  mailbox_business: 'Receive mail in your business name · commonly used for business registration and correspondence · mail & parcel forwarding available · all carriers accepted.',
};

async function reset() {
  const tables = ['audit_log', 'newsletter_subscribers', 'notifications', 'notification_templates', 'requests', 'mail_items', 'subscriptions', 'booking_allocations', 'bookings', 'customer_passes', 'payments', 'order_items', 'orders', 'carts', 'closures', 'spaces', 'plans', 'products', 'categories', 'projects', 'reviews', 'media', 'menus', 'page_blocks', 'pages', 'password_resets', 'customers', 'admin_users', 'settings'];
  for (const t of tables) await knex(t).del();
}

async function seedContent() {
  for (const [k, v] of Object.entries(SETTINGS)) await setSetting(k, v);
  for (const [k, v] of Object.entries(MENUS)) await knex('menus').insert({ key: k, items: J(v), updated_at: nowIso() });

  const catIds = {};
  for (const [i, [slug, name, image, description]] of CATEGORIES.entries()) catIds[slug] = await insert('categories', { slug, name, image, description, sort_order: i });

  for (const [i, p] of data('products.json').entries()) {
    await insert('products', {
      sku: p.sku, slug: p.slug, name: p.name, category_id: p.category ? catIds[p.category] : null, type: p.type, price: p.price, taxable: p.taxable,
      short_description: p.short_description || null, description: p.description || null, details: p.details || null, specs: p.specs || null,
      key_features: p.key_features || null, how_it_works: p.how_it_works || null, faq: J(p.faq || []), images: J(p.images || []),
      stock_qty: p.stock_qty ?? null, track_stock: false, pickup_available: p.pickup_available !== false, requires_upload: Boolean(p.requires_upload),
      upload_hint: p.upload_hint || null, options: J(p.options || []), meta_title: p.meta_title || null, meta_description: p.meta_description || null,
      status: p.status, sort_order: i, legacy_id: p.legacy_id,
    });
  }

  for (const [i, pl] of PLANS.entries()) {
    await insert('plans', {
      code: pl.code, kind: pl.kind, category: pl.category, name: pl.name, tagline: pl.tagline || null, description: MAILBOX_DESC[pl.category] || null,
      unit: pl.unit, units: pl.units, hours_per_unit: pl.hours_per_unit || null, price: pl.price, compare_at_price: pl.compare_at_price || null,
      setup_fee: pl.setup_fee || 0, badge: pl.badge || null, is_pay_as_you_go: Boolean(pl.is_pay_as_you_go), is_transferable: Boolean(pl.is_transferable),
      is_refundable: false, is_active: true, sort_order: i,
    });
  }

  for (const s of data('spaces.json')) {
    await insert('spaces', {
      slug: s.slug, name: s.name, type: s.type, capacity_label: s.capacity_label, capacity: s.capacity, seats: s.seats, guests_allowed: s.guests_allowed,
      short_description: s.short_description, description: s.description, images: J(s.images), amenities: J(SETTINGS.resources),
      hourly_rate: s.hourly_rate, is_bookable: s.is_bookable, requires_approval: s.requires_approval, min_hours: s.min_hours, tour_url: s.tour_url,
      meta_title: s.meta_title, meta_description: s.meta_description, is_active: true, sort_order: s.sort_order,
    });
  }

  for (const pg of data('pages.json')) {
    const id = await insert('pages', { slug: pg.slug, title: pg.title, meta_title: pg.meta_title, meta_description: pg.meta_description, status: 'published' });
    for (const [i, b] of pg.blocks.entries()) {
      const d = { ...b.data };
      if (b.anchor) d.anchor = b.anchor;
      await insert('page_blocks', { page_id: id, type: b.type, data: J(d), sort_order: i, is_visible: true });
    }
  }
  for (const r of data('reviews.json')) await insert('reviews', { ...r, is_visible: true });
  for (const [i, p] of data('projects.json').entries()) await insert('projects', { ...p, images: J(p.images), sort_order: i, is_published: true });
  for (const tpl of templates) await insert('notification_templates', { ...tpl, is_active: true });
}

async function seedAdmin() {
  const email = (process.env.ADMIN_EMAIL || 'admin@1homeoffice.com').toLowerCase();
  if (await knex('admin_users').where({ email }).first()) return;
  await insert('admin_users', { name: process.env.ADMIN_NAME || 'Admin', email, password_hash: await hash(process.env.ADMIN_PASSWORD || 'ChangeMe-1HomeOffice!'), role: 'owner', is_active: true });
  await insert('admin_users', { name: 'Front Desk', email: 'desk@1homeoffice.com', password_hash: await hash(process.env.ADMIN_PASSWORD || 'ChangeMe-1HomeOffice!'), role: 'staff', is_active: true });
}

/** Demo customer with a realistic history so every portal/admin screen has something to show. */
async function seedDemo() {
  const TZ = 'America/New_York';
  const cid = await insert('customers', { first_name: 'Jordan', last_name: 'Rivera', email: 'demo@1homeoffice.test', phone: '(212) 555-0142', password_hash: await hash('Demo-12345'), company: 'Rivera Studio LLC', city: 'New York', state: 'NY', zip: '10011', notify_email: true, notify_sms: true });
  const cid2 = await insert('customers', { first_name: 'Priya', last_name: 'Shah', email: 'priya@1homeoffice.test', phone: '(646) 555-0199', password_hash: await hash('Demo-12345') });
  const plan = (code) => knex('plans').where({ code }).first();
  const meetingPack = await plan('WKSP-CFRM-2PACK-8HOUR-REV');
  const alcove5 = await plan('WKSP-ALCV-5PACK-5DAYS-REV');
  const mbox = await plan('MBOX-BUSINESS-6M');
  const daysAgo = (n) => DateTime.utc().minus({ days: n }).toISO();

  const oid = await insert('orders', { number: 'ONHO-DEMO01', customer_id: cid, status: 'completed', fulfillment: 'digital', subtotal: 1370, tax: 0, total: 1370, email: 'demo@1homeoffice.test', paid_at: daysAgo(20), created_at: daysAgo(20) });
  for (const [pl, price] of [[meetingPack, 550], [alcove5, 400], [mbox, 420]]) await knex('order_items').insert({ order_id: oid, item_type: 'plan', ref_id: pl.id, sku: pl.code, name: pl.name, qty: 1, unit_price: price, line_total: price, taxable: false, options: '{}' });
  await knex('payments').insert({ order_id: oid, customer_id: cid, provider: 'demo', provider_ref: 'demo_pi_seed', type: 'charge', amount: 1370, status: 'succeeded', method_label: 'VISA •••• 4242', created_at: daysAgo(20) });
  const oid2 = await insert('orders', { number: 'ONHO-DEMO02', customer_id: cid2, status: 'processing', fulfillment: 'pickup', subtotal: 23.36, tax: 2.07, total: 25.43, email: 'priya@1homeoffice.test', paid_at: daysAgo(1), created_at: daysAgo(1) });
  await knex('order_items').insert({ order_id: oid2, item_type: 'product', ref_id: 1, sku: 'PKMT-BOX-36-(16x12x8)', name: '16x12x8 - Corrugated Shipping Box', qty: 4, unit_price: 5.84, line_total: 23.36, taxable: true, options: '{}' });
  await knex('payments').insert({ order_id: oid2, customer_id: cid2, provider: 'demo', provider_ref: 'demo_pi_seed2', type: 'charge', amount: 25.43, status: 'succeeded', method_label: 'MASTERCARD •••• 4444', created_at: daysAgo(1) });

  const mp = await insert('customer_passes', { customer_id: cid, plan_id: meetingPack.id, order_id: oid, category: 'meeting', name: meetingPack.name, unit: 'hour', units_total: 8, units_used: 4, is_transferable: true, status: 'active', created_at: daysAgo(20) });
  const ap = await insert('customer_passes', { customer_id: cid, plan_id: alcove5.id, order_id: oid, category: 'alcove', name: alcove5.name, unit: 'day', hours_per_unit: 8, units_total: 5, units_used: 2, is_transferable: true, status: 'active', created_at: daysAgo(20) });

  const sp = async (slug) => knex('spaces').where({ slug }).first();
  const at = (days, hour, len) => {
    let d = DateTime.now().setZone(TZ).plus({ days }).set({ hour, minute: 0, second: 0, millisecond: 0 });
    while (d.weekday > 5) d = d.plus({ days: days >= 0 ? 1 : -1 });
    return [d.toUTC().toISO(), d.plus({ hours: len }).toUTC().toISO()];
  };
  const mk = async (space, cat, [s, e], units, status, passId, extra = {}) => {
    const id = await insert('bookings', { ref: 'BK-DEMO' + Math.floor(Math.random() * 900 + 100), customer_id: extra.customer_id || cid, space_id: space.id, category: cat, start_at: s, end_at: e, units, payment_mode: passId ? 'pass' : 'quote', status, approved_at: status === 'approved' ? nowIso() : null, guests: extra.guests || 0, ...extra });
    if (passId) await knex('booking_allocations').insert({ booking_id: id, pass_id: passId, units });
    return id;
  };
  await mk(await sp('carrara'), 'meeting', at(-6, 10, 2), 2, 'completed', mp);
  await mk(await sp('trenza'), 'meeting', at(5, 14, 2), 2, 'approved', mp);
  await mk(await sp('pietra'), 'alcove', at(-3, 9, 8), 1, 'completed', ap);
  await mk(await sp('palladio'), 'alcove', at(3, 9, 8), 1, 'pending', ap, { guests: 1 });
  await mk(await sp('innercourtyard'), 'event', at(21, 18, 4), 4, 'inquiry', null, { customer_id: cid2, guests: 20, customer_notes: 'Team offsite dinner — about 20 people, light catering.' });

  const sid = await insert('subscriptions', { customer_id: cid, plan_id: mbox.id, order_id: oid, kind: 'business', mailbox_number: '214', business_name: 'Rivera Studio LLC', status: 'active', start_date: DateTime.now().setZone(TZ).minus({ months: 5, days: 10 }).toISODate(), end_date: DateTime.now().setZone(TZ).plus({ days: 20 }).toISODate(), auto_renew: true, id_verified_at: daysAgo(160), authorized_names: J(['Jordan Rivera']) });
  await insert('mail_items', { subscription_id: sid, customer_id: cid, item_type: 'package', carrier: 'UPS', tracking: '1Z999AA10123456784', received_at: daysAgo(1), status: 'awaiting_pickup' });
  await insert('mail_items', { subscription_id: sid, customer_id: cid, item_type: 'letter', carrier: 'USPS', received_at: daysAgo(9), status: 'picked_up', picked_up_at: daysAgo(8) });
  await insert('requests', { ref: 'RQ-DEMO01', type: 'shipping_quote', customer_id: cid2, name: 'Priya Shah', email: 'priya@1homeoffice.test', phone: '(646) 555-0199', status: 'new', data: J({ item: 'Framed painting', fragile: 'Yes', dimensions: '30 × 24 × 3 in', weight: '12 lb', destination: 'Austin, TX 78701', speed: 'Standard' }) });
  await insert('notifications', { customer_id: cid, channel: 'inapp', event: 'mailbox_item_received', subject: 'Item ready for pickup', body: 'package from UPS · box #214', status: 'sent', created_at: daysAgo(1) });
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--reset')) await reset();
  const has = await knex('pages').first('id');
  if (has && !args.includes('--reset')) {
    console.log('Database already seeded — skipping content (use --reset to rebuild).');
  } else {
    await seedContent();
    console.log('Content seeded.');
  }
  await seedAdmin();
  if (args.includes('--demo') && !(await knex('customers').where({ email: 'demo@1homeoffice.test' }).first())) {
    await seedDemo();
    console.log('Demo data seeded.');
  }
  await knex.destroy();
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
module.exports = { SETTINGS, MENUS, PLANS };
