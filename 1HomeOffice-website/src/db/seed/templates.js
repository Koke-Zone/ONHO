/**
 * Default notification templates. Bodies are Markdown (email) or plain text (SMS / in-app).
 * Every template is editable in Admin → Notifications → Templates. {{variables}} are listed there.
 */
const t = (event, channel, subject, body, description, audience = 'customer') => ({ event, channel, subject, body, description, audience });
const SIG = '\n\nSee you soon,\nThe 1HomeOffice team · {{site_phone}}';

module.exports = [
  // ---------- account ----------
  t('account_welcome', 'email', 'Welcome to 1HomeOffice, {{first_name}}', 'Your account is ready. From your portal you can buy passes, book rooms and alcoves, manage your mailbox and track every order.\n\n[Open your portal]({{portal_url}})' + SIG, 'Sent when a customer creates an account'),
  t('account_welcome', 'inapp', 'Welcome aboard', 'Your account is ready — buy a pass or book a space any time from here.', 'In-app welcome'),
  t('password_reset', 'email', 'Reset your 1HomeOffice password', 'We received a request to reset your password. This link works for 1 hour:\n\n[Choose a new password]({{reset_url}})\n\nIf you didn’t ask for this, you can ignore this email.', 'Password reset link'),

  // ---------- orders ----------
  t('order_confirmation', 'email', 'Order {{order_number}} confirmed — thank you!', 'Thanks for your order, {{first_name}}. Here’s your receipt.\n\n{{order_items}}\n\n**Total paid: {{order_total}}** ({{payment_method}})\n\n[View your order]({{order_url}})' + SIG, 'Receipt after a successful payment'),
  t('order_confirmation', 'inapp', 'Order {{order_number}} confirmed', 'Payment of {{order_total}} received. Thank you!', 'In-app receipt'),
  t('order_refunded', 'email', 'Refund issued for order {{order_number}}', 'We’ve refunded **{{refund_amount}}** to your original payment method. {{refund_note}}\n\nRefunds usually appear within 5–10 business days.' + SIG, 'Refund confirmation'),
  t('order_refunded', 'sms', null, '1HomeOffice: we refunded {{refund_amount}} for order {{order_number}}. It can take 5–10 business days to appear.', 'Refund SMS'),
  t('order_refunded', 'inapp', 'Refund issued', '{{refund_amount}} refunded for order {{order_number}}.', 'In-app refund'),
  t('pass_purchased', 'email', 'Your pass is ready — book your space', 'Great news, {{first_name}} — your pass is in your wallet:\n\n{{pass_summary}}\n\nPasses never expire. Pick a date and time whenever you’re ready:\n\n[Book a space now]({{book_url}})\n\nBookings are confirmed within 24 hours.' + SIG, 'Sent after a Day Pass / Meeting Pass purchase'),
  t('pass_purchased', 'sms', null, '1HomeOffice: your pass is ready! Book your space any time: {{book_url}}', 'Pass ready SMS'),
  t('pass_purchased', 'inapp', 'Your pass is ready', 'Book a date and time whenever you’re ready.', 'In-app pass ready'),
  t('pass_transferred_in', 'email', '{{from_name}} transferred a pass to you', '{{from_name}} has transferred **{{pass_name}}** to your 1HomeOffice account.\n\n[Book a space]({{book_url}})' + SIG, 'Recipient of a pack transfer'),
  t('pass_transferred_in', 'sms', null, '1HomeOffice: {{from_name}} transferred "{{pass_name}}" to you. Book: {{book_url}}', 'Recipient SMS'),
  t('pass_transferred_in', 'inapp', 'You received a pass', '{{from_name}} transferred {{pass_name}} to you.', 'Recipient in-app'),
  t('pass_transferred_out', 'email', 'Your pass was transferred', '**{{pass_name}}** has been transferred to {{to_email}}. It no longer appears in your wallet.' + SIG, 'Sender of a pack transfer'),

  // ---------- bookings ----------
  t('booking_requested', 'email', 'We received your booking request ({{booking_ref}})', 'Thanks, {{first_name}}! Your request is with our team and will be confirmed within 24 hours.\n\n- **Space:** {{space_name}}\n- **When:** {{booking_when}}\n- **Using:** {{units_label}}\n\n[Manage this booking]({{booking_url}})' + SIG, 'Customer submitted a booking that needs approval'),
  t('booking_requested', 'sms', null, '1HomeOffice: request {{booking_ref}} received for {{space_name}}, {{booking_when}}. We’ll confirm within 24h.', 'Booking request SMS'),
  t('booking_requested', 'inapp', 'Booking request received', '{{space_name}} · {{booking_when}} — awaiting confirmation.', 'In-app'),
  t('booking_approved', 'email', 'Confirmed: {{space_name}}, {{booking_date}}', 'You’re all set, {{first_name}}. Your booking is confirmed.\n\n- **Space:** {{space_name}}\n- **When:** {{booking_when}}\n- **Reference:** {{booking_ref}}\n- **Where:** {{site_address}}\n\nPlease arrive a few minutes early; access requires a confirmed booking. Changes are free up to 48 hours before the start time.\n\n[Add to calendar or manage]({{booking_url}})' + SIG, 'Booking confirmed by staff (or auto-approved)'),
  t('booking_approved', 'sms', null, '1HomeOffice: confirmed! {{space_name}}, {{booking_when}}. Ref {{booking_ref}}. 245 8th Ave.', 'Booking confirmed SMS'),
  t('booking_approved', 'inapp', 'Booking confirmed', '{{space_name}} · {{booking_when}}', 'In-app'),
  t('booking_declined', 'email', 'We couldn’t confirm {{booking_ref}}', 'Sorry, {{first_name}} — we couldn’t confirm your booking for {{space_name}} on {{booking_when}}.\n\n{{decline_reason}}\n\nAny pass credit used has been returned to your wallet. [Choose another time]({{book_url}})' + SIG, 'Booking declined by staff'),
  t('booking_declined', 'sms', null, '1HomeOffice: we couldn’t confirm {{booking_ref}} ({{booking_when}}). Your credit is back in your wallet — please pick another time.', 'Declined SMS'),
  t('booking_declined', 'inapp', 'Booking not confirmed', '{{space_name}} · {{booking_when}} — credit returned. {{decline_reason}}', 'In-app'),
  t('booking_cancelled', 'email', 'Booking {{booking_ref}} cancelled', 'Your booking for {{space_name}} on {{booking_when}} has been cancelled.\n\n{{refund_note}}' + SIG, 'Booking cancelled'),
  t('booking_cancelled', 'sms', null, '1HomeOffice: booking {{booking_ref}} ({{booking_when}}) cancelled. {{refund_note}}', 'Cancelled SMS'),
  t('booking_cancelled', 'inapp', 'Booking cancelled', '{{space_name}} · {{booking_when}}. {{refund_note}}', 'In-app'),
  t('booking_rescheduled', 'email', 'Booking {{booking_ref}} moved to {{booking_date}}', 'Your booking is now:\n\n- **Space:** {{space_name}}\n- **When:** {{booking_when}}\n\n[View booking]({{booking_url}})' + SIG, 'Booking date/time changed'),
  t('booking_rescheduled', 'sms', null, '1HomeOffice: {{booking_ref}} moved to {{booking_when}}.', 'Rescheduled SMS'),
  t('booking_rescheduled', 'inapp', 'Booking rescheduled', '{{space_name}} · {{booking_when}}', 'In-app'),
  t('booking_reminder_24h', 'email', 'See you tomorrow — {{space_name}}', 'A quick reminder of your booking:\n\n- **When:** {{booking_when}}\n- **Where:** {{site_address}}\n\nComplimentary coffee, tea and sparkling water are on us.' + SIG, 'Reminder 1 day before'),
  t('booking_reminder_24h', 'sms', null, '1HomeOffice reminder: {{space_name}} tomorrow, {{booking_time}}. 245 8th Ave.', '1-day SMS reminder'),
  t('booking_reminder_1h', 'sms', null, '1HomeOffice: your {{space_name}} booking starts at {{booking_time}} — see you soon!', '1-hour SMS reminder'),
  t('booking_reminder_1h', 'inapp', 'Starting soon', '{{space_name}} at {{booking_time}}', 'In-app 1-hour reminder'),
  t('booking_thank_you', 'email', 'Thanks for working with us today', 'We hope your time in {{space_name}} was calm and focused, {{first_name}}.\n\nIf you have a minute, a quick review helps our small Chelsea team enormously:\n\n[Leave a Google review]({{review_url}})\n\nReady for the next one? [Book again]({{book_url}})' + SIG, 'After the booking ends'),
  t('booking_thank_you', 'inapp', 'Thanks for visiting', 'Hope it went well — book your next session any time.', 'In-app'),

  // ---------- events ----------
  t('event_inquiry_received', 'email', 'Event inquiry {{booking_ref}} received', 'Thanks for your interest in {{space_name}} for {{booking_date}} ({{guests}} guests). A member of our team will reply within one business day with availability and a quote.' + SIG, 'Event inquiry acknowledgement'),
  t('event_inquiry_received', 'inapp', 'Event inquiry received', '{{space_name}} · {{booking_date}} — we’ll be in touch with a quote.', 'In-app'),
  t('event_quote_ready', 'email', 'Your quote for {{space_name}}', 'Here’s your quote for {{booking_when}}:\n\n- **Total:** {{quote_total}}\n- **Deposit to secure the date:** {{deposit_amount}} (food & beverage plus 20% of the rest, non-refundable)\n- **Balance:** {{balance_amount}}, due by {{balance_due}}\n\n[Review and pay the deposit]({{booking_url}})' + SIG, 'Staff sent an event quote'),
  t('event_quote_ready', 'sms', null, '1HomeOffice: your event quote is ready ({{quote_total}}). Pay the {{deposit_amount}} deposit to secure your date: {{booking_url}}', 'Quote SMS'),
  t('event_quote_ready', 'inapp', 'Event quote ready', 'Total {{quote_total}} · deposit {{deposit_amount}}', 'In-app'),
  t('event_deposit_paid', 'email', 'Your date is secured — {{space_name}}', 'Deposit received — {{booking_when}} is yours. The balance is due 72 hours before the event; we’ll remind you.' + SIG, 'Event deposit paid'),
  t('event_deposit_paid', 'inapp', 'Event confirmed', '{{space_name}} · {{booking_when}}', 'In-app'),
  t('event_balance_due', 'email', 'Balance due for your event on {{booking_date}}', 'A friendly reminder that the balance of **{{balance_amount}}** is due by {{balance_due}}.\n\n[Pay the balance]({{booking_url}})' + SIG, 'Balance reminder'),
  t('event_balance_due', 'sms', null, '1HomeOffice: event balance {{balance_amount}} due by {{balance_due}}. Pay: {{booking_url}}', 'Balance SMS'),
  t('event_balance_paid', 'email', 'Paid in full — we’re ready for your event', 'Thank you — your event on {{booking_when}} is paid in full.' + SIG, 'Balance paid'),

  // ---------- mailboxes ----------
  t('mailbox_order_received', 'email', 'Your mailbox order is in — next steps', 'Thanks, {{first_name}}! We’ve reserved your **{{plan_name}}** ({{start_date}} – {{end_date}}).\n\n**To activate it:** bring a government-issued photo ID to 245 8th Avenue (USPS Form 1583 is completed at the counter). We’ll assign your mailbox number and text you when it’s live.' + SIG, 'Mailbox purchased, pending setup'),
  t('mailbox_order_received', 'inapp', 'Mailbox reserved', 'Bring a photo ID to activate your mailbox.', 'In-app'),
  t('mailbox_activated', 'email', 'Your Chelsea mailbox #{{mailbox_number}} is live', 'Your mailbox is active. Use this address for mail and packages:\n\n**{{mailing_address}}**\n\nWe’ll text and email you whenever something arrives.' + SIG, 'Mailbox activated by staff'),
  t('mailbox_activated', 'sms', null, '1HomeOffice: mailbox #{{mailbox_number}} is live! Address: {{mailing_address}}', 'Activation SMS'),
  t('mailbox_activated', 'inapp', 'Mailbox active', 'Your address: {{mailing_address}}', 'In-app'),
  t('mailbox_item_received', 'email', 'Package received for mailbox #{{mailbox_number}}', 'Good news — we’ve received a {{item_type}}{{carrier_text}} for you. It’s held securely at 245 8th Avenue until you pick it up (photo ID required).' + SIG, 'Staff logged an incoming item'),
  t('mailbox_item_received', 'sms', null, '1HomeOffice: a {{item_type}}{{carrier_text}} arrived for box #{{mailbox_number}}. Ready for pickup at 245 8th Ave.', 'Package received SMS'),
  t('mailbox_item_received', 'inapp', 'Item ready for pickup', '{{item_type}}{{carrier_text}} · box #{{mailbox_number}}', 'In-app'),
  t('mailbox_renewal_reminder', 'email', 'Mailbox #{{mailbox_number}} renews in {{days_left}} days', 'Your mailbox plan ends on **{{end_date}}**. Renew in a few clicks to keep your Chelsea address without interruption.\n\n[Renew now]({{renew_url}})' + SIG, 'Sent 30, 14 and 7 days before the end date'),
  t('mailbox_renewal_reminder', 'sms', null, '1HomeOffice: mailbox #{{mailbox_number}} ends {{end_date}} ({{days_left}} days). Renew: {{renew_url}}', 'Renewal SMS'),
  t('mailbox_renewal_reminder', 'inapp', 'Mailbox renewal due', 'Ends {{end_date}} — renew to keep your address.', 'In-app'),
  t('mailbox_expired', 'email', 'Your mailbox plan has ended', 'Your plan for mailbox #{{mailbox_number}} ended on {{end_date}}. Mail is kept for 6 months after closure and packages for 1 month — renew any time to reactivate.\n\n[Renew now]({{renew_url}})' + SIG, 'Plan expired'),
  t('mailbox_expired', 'sms', null, '1HomeOffice: mailbox #{{mailbox_number}} plan ended {{end_date}}. Renew: {{renew_url}}', 'Expired SMS'),

  // ---------- requests ----------
  t('request_received', 'email', 'We received your request ({{request_ref}})', 'Thanks, {{first_name}} — your {{request_type}} is with our team. We usually reply the same business day.\n\n{{request_summary}}' + SIG, 'Design / quote / inquiry acknowledgement'),
  t('request_received', 'inapp', 'Request received', '{{request_type}} · {{request_ref}}', 'In-app'),

  // ---------- staff alerts ----------
  t('admin_booking_request', 'email', 'Approval needed: {{space_name}}, {{booking_date}}', '**{{customer_name}}** requested **{{space_name}}** for {{booking_when}} ({{units_label}}).\n\n[Review in admin]({{admin_url}}/bookings?status=pending)', 'Staff: booking needs approval', 'admin'),
  t('admin_booking_request', 'sms', null, 'ONHO admin: approval needed — {{customer_name}}, {{space_name}}, {{booking_when}}', 'Staff SMS', 'admin'),
  t('admin_booking_request', 'inapp', 'Approval needed', '{{customer_name}} · {{space_name}} · {{booking_when}}', 'Staff in-app', 'admin'),
  t('admin_booking_cancelled', 'email', 'Cancelled: {{space_name}}, {{booking_date}}', '{{customer_name}} cancelled {{booking_ref}} ({{booking_when}}).', 'Staff: customer cancelled', 'admin'),
  t('admin_booking_cancelled', 'inapp', 'Booking cancelled', '{{customer_name}} · {{space_name}} · {{booking_when}}', 'Staff in-app', 'admin'),
  t('admin_new_order', 'email', 'New order {{order_number}} — {{order_total}}', '**{{customer_name}}** placed order {{order_number}}:\n\n{{order_items}}\n\n[Open in admin]({{admin_url}}/orders)', 'Staff: new paid order', 'admin'),
  t('admin_new_order', 'inapp', 'New order {{order_number}}', '{{customer_name}} · {{order_total}}', 'Staff in-app', 'admin'),
  t('admin_event_inquiry', 'email', 'Event inquiry: {{space_name}}, {{booking_date}}', '**{{customer_name}}** asked about {{space_name}} for {{booking_when}} ({{guests}} guests).\n\n[Send a quote]({{admin_url}}/bookings?status=inquiry)', 'Staff: event inquiry', 'admin'),
  t('admin_event_inquiry', 'inapp', 'Event inquiry', '{{customer_name}} · {{space_name}} · {{booking_date}}', 'Staff in-app', 'admin'),
  t('admin_mailbox_setup', 'email', 'Mailbox setup needed for {{customer_name}}', 'A mailbox plan was purchased (order {{order_number}}). Verify ID and assign a box number.\n\n[Open mailboxes]({{admin_url}}/mailboxes?status=pending_setup)', 'Staff: mailbox needs setup', 'admin'),
  t('admin_mailbox_setup', 'inapp', 'Mailbox setup needed', '{{customer_name}} · {{order_number}}', 'Staff in-app', 'admin'),
  t('admin_new_request', 'email', 'New {{request_type}} — {{request_ref}}', '**{{customer_name}}** ({{customer_email}}, {{customer_phone}})\n\n{{request_summary}}\n\n[Open in admin]({{admin_url}}/requests)', 'Staff: new form submission', 'admin'),
  t('admin_new_request', 'inapp', 'New {{request_type}}', '{{customer_name}} · {{request_ref}}', 'Staff in-app', 'admin'),
  t('admin_event_balance_overdue', 'email', 'Event balance overdue — {{booking_ref}}', 'The balance of {{balance_amount}} for {{space_name}} ({{booking_when}}) was not paid 72 hours before the event. Under the Spaces Policy you may cancel and retain the deposit.', 'Staff: balance overdue', 'admin'),
];
