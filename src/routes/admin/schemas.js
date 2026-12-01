/** Form schemas for Settings, Menus and the generic CRUD screens. */
const days = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const DAY_LABEL = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };

const SETTINGS_SCHEMA = {
  site: { label: 'Business details', fields: [
    { key: 'name', label: 'Business name', type: 'text' }, { key: 'tagline', label: 'Tagline', type: 'text' },
    { key: 'phone', label: 'Phone (display)', type: 'text' }, { key: 'phone_href', label: 'Phone link (tel:+1…)', type: 'text' },
    { key: 'email', label: 'Email', type: 'text' }, { key: 'address', label: 'Address', type: 'text' }, { key: 'address_short', label: 'Short address', type: 'text' },
    { key: 'whatsapp', label: 'WhatsApp link (https://wa.me/…)', type: 'url' }, { key: 'review_url', label: 'Google review link', type: 'url' },
    { key: 'tour_url', label: '3D tour link', type: 'url' }, { key: 'maps_url', label: 'Google Maps link', type: 'url' }, { key: 'directions_url', label: 'Directions link', type: 'url' },
    { key: 'map_embed', label: 'Map embed URL', type: 'url' }, { key: 'established', label: 'Established (year)', type: 'text' },
    { key: 'footer_blurb', label: 'Footer text', type: 'textarea' }, { key: 'newsletter_text', label: 'Newsletter text', type: 'textarea' },
    { key: 'social', label: 'Social links', type: 'group', fields: ['instagram', 'facebook', 'youtube', 'linkedin', 'tiktok', 'yelp'].map((k) => ({ key: k, label: k[0].toUpperCase() + k.slice(1), type: 'url' })) },
  ] },
  branding: { label: 'Brand & logo', fields: [
    { key: 'primary', label: 'Brand orange', type: 'color' }, { key: 'primary_dark', label: 'Orange (hover/dark)', type: 'color' }, { key: 'grey', label: 'Brand grey', type: 'color' },
    { key: 'ink', label: 'Text / dark sections', type: 'color' }, { key: 'cream', label: 'Warm background', type: 'color' }, { key: 'sand', label: 'Warm background 2', type: 'color' },
    { key: 'logo_url', label: 'Logo', type: 'image' }, { key: 'footer_logo_url', label: 'Footer logo (light)', type: 'image' }, { key: 'payment_icons_url', label: 'Payment icons image', type: 'image' },
  ] },
  announcements: { label: 'Announcement bar', wrap: 'items', fields: [
    { key: 'items', label: 'Messages (rotate at the top of every page)', type: 'list', itemLabel: 'text', fields: [{ key: 'text', label: 'Message', type: 'text' }, { key: 'url', label: 'Link', type: 'url' }] },
  ] },
  booking: { label: 'Booking rules', fields: [
    { key: 'hours', label: 'Opening hours for Workstations, Alcoves & Meeting Rooms', type: 'group', fields: days.map((d) => ({ key: d, label: DAY_LABEL[d], type: 'hours' })) },
    { key: 'cancel_window_hours', label: 'Free cancellation / change window (hours before start)', type: 'number' },
    { key: 'min_notice_minutes', label: 'Minimum notice for new bookings (minutes)', type: 'number' },
    { key: 'max_advance_days', label: 'How far ahead customers can book (days)', type: 'number' },
    { key: 'slot_minutes', label: 'Start-time interval (minutes)', type: 'number' },
    { key: 'meeting_hourly_rate', label: 'Meeting room standard hourly rate ($)', type: 'number' },
    { key: 'meeting_min_hours_paid', label: 'Minimum hours — pay-as-you-go meeting bookings', type: 'number' },
    { key: 'meeting_min_hours_pass', label: 'Minimum hours — meeting bookings using a pack', type: 'number' },
    { key: 'payment_hold_minutes', label: 'Hold an unpaid slot for (minutes)', type: 'number' },
    { key: 'event_deposit_pct', label: 'Event deposit — % of non-F&B total (plus all F&B)', type: 'number' },
    { key: 'event_balance_due_hours', label: 'Event balance due (hours before event)', type: 'number' },
  ] },
  tax: { label: 'Tax', fields: [{ key: 'rate', label: 'Sales tax rate (%)', type: 'number' }, { key: 'label', label: 'Label on receipts', type: 'text' }, { key: 'services_taxable', label: 'Charge tax on passes, bookings and mailboxes', type: 'bool' }] },
  copy_pricing: { label: 'Copy pricing', fields: [
    { key: 'base', label: 'Base price per printed side ($)', type: 'group', fields: ['8.5 x 11|Black&White', '8.5 x 11|Color', '8.5 x 14|Black&White', '8.5 x 14|Color', '11 x 17|Black&White', '11 x 17|Color'].map((k) => ({ key: k, label: k.replace('|', ' · '), type: 'number' })) },
    { key: 'paper_multiplier', label: 'Paper multipliers', type: 'group', fields: ['24 gsm Basic', '24 gsm Standard', '24 gsm Card', '28 gsm Basic', '28 gsm Standard', '28 gsm Card'].map((k) => ({ key: k, label: k, type: 'number' })) },
    { key: 'double_side_multiplier', label: 'Double-sided multiplier', type: 'number' },
    { key: 'punch_fee_per_page', label: 'Hole-punch fee per page ($)', type: 'group', fields: ['No Punch Hole', '2 Punch Holes', '3 Punch Holes'].map((k) => ({ key: k, label: k, type: 'number' })) },
    { key: 'min_price', label: 'Minimum per page ($)', type: 'number' }, { key: 'max_price', label: 'Maximum per page ($)', type: 'number' }, { key: 'service_fee', label: 'Service fee per copy order ($)', type: 'number' },
  ] },
  notifications: { label: 'Staff alerts', fields: [
    { key: 'admin_emails', label: 'Staff alert emails (one per line)', type: 'lines' }, { key: 'admin_sms', label: 'Staff alert mobile numbers (one per line)', type: 'lines' },
  ] },
  resources: { label: 'Amenities', wrap: 'items', fields: [{ key: 'items', label: 'Amenities shown on space pages (one per line)', type: 'lines' }] },
  mailbox: { label: 'Mailboxes', fields: [{ key: 'address_format', label: 'Mailing address format ({{box}} = mailbox number)', type: 'text' }, { key: 'retention_note', label: 'Retention note', type: 'textarea' }] },
  integrations: { label: 'Integrations', fields: [{ key: 'trustindex_id', label: 'Trustindex widget ID (optional)', type: 'text' }, { key: 'google_analytics_id', label: 'Google Analytics 4 measurement ID (G-…)', type: 'text' }] },
};

const MENU_SCHEMA = [
  { key: 'items', label: 'Links', type: 'list', itemLabel: 'label', fields: [
    { key: 'label', label: 'Label', type: 'text' }, { key: 'url', label: 'Link', type: 'url' },
    { key: 'children', label: 'Dropdown links', type: 'list', itemLabel: 'label', fields: [{ key: 'label', label: 'Label', type: 'text' }, { key: 'url', label: 'Link', type: 'url' }] },
  ] },
];

module.exports = { SETTINGS_SCHEMA, MENU_SCHEMA };
