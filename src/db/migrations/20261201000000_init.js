/**
 * 1HomeOffice — initial schema.
 * Portable across SQLite (dev) and PostgreSQL (prod): JSON is stored as text,
 * timestamps as ISO-8601 UTC strings, money as decimal(10,2).
 */
exports.up = async function (knex) {
  const ts = (t) => {
    t.string('created_at', 32).notNullable().defaultTo(knex.fn.now());
    t.string('updated_at', 32);
  };

  await knex.schema.createTable('settings', (t) => {
    t.string('key', 80).primary();
    t.text('value'); // JSON
    t.string('updated_at', 32);
  });

  await knex.schema.createTable('admin_users', (t) => {
    t.increments('id');
    t.string('name', 120).notNullable();
    t.string('email', 190).notNullable().unique();
    t.string('phone', 40);
    t.string('password_hash', 120).notNullable();
    t.string('role', 20).notNullable().defaultTo('staff'); // owner | manager | staff
    t.boolean('is_active').notNullable().defaultTo(true);
    t.string('last_login_at', 32);
    ts(t);
  });

  await knex.schema.createTable('customers', (t) => {
    t.increments('id');
    t.string('first_name', 80).notNullable();
    t.string('last_name', 80);
    t.string('email', 190).notNullable().unique();
    t.string('phone', 40);
    t.string('password_hash', 120);
    t.string('company', 160);
    t.string('address_line1', 160);
    t.string('address_line2', 160);
    t.string('city', 80);
    t.string('state', 40);
    t.string('zip', 20);
    t.boolean('notify_email').notNullable().defaultTo(true);
    t.boolean('notify_sms').notNullable().defaultTo(true);
    t.boolean('notify_marketing').notNullable().defaultTo(false);
    t.boolean('whatsapp_opt_in').notNullable().defaultTo(false);
    t.string('status', 20).notNullable().defaultTo('active'); // active | suspended
    t.integer('referred_by').references('customers.id').onDelete('SET NULL');
    t.text('admin_notes');
    t.string('last_login_at', 32);
    ts(t);
  });

  await knex.schema.createTable('password_resets', (t) => {
    t.increments('id');
    t.string('user_type', 10).notNullable(); // customer | admin
    t.integer('user_id').notNullable();
    t.string('token_hash', 128).notNullable().index();
    t.string('expires_at', 32).notNullable();
    t.string('used_at', 32);
    ts(t);
  });

  // ---------- CMS ----------
  await knex.schema.createTable('pages', (t) => {
    t.increments('id');
    t.string('slug', 160).notNullable().unique(); // '' = home
    t.string('title', 200).notNullable();
    t.string('meta_title', 200);
    t.string('meta_description', 400);
    t.string('og_image', 500);
    t.string('status', 20).notNullable().defaultTo('published'); // published | draft
    t.boolean('in_sitemap').notNullable().defaultTo(true);
    t.integer('updated_by').references('admin_users.id').onDelete('SET NULL');
    ts(t);
  });

  await knex.schema.createTable('page_blocks', (t) => {
    t.increments('id');
    t.integer('page_id').notNullable().references('pages.id').onDelete('CASCADE');
    t.string('type', 40).notNullable();
    t.text('data').notNullable(); // JSON
    t.integer('sort_order').notNullable().defaultTo(0);
    t.boolean('is_visible').notNullable().defaultTo(true);
    ts(t);
    t.index(['page_id', 'sort_order']);
  });

  await knex.schema.createTable('menus', (t) => {
    t.string('key', 40).primary(); // header | footer_info | footer_service | social
    t.text('items').notNullable(); // JSON [{label,url,children?}]
    t.string('updated_at', 32);
  });

  await knex.schema.createTable('media', (t) => {
    t.increments('id');
    t.string('filename', 255).notNullable();
    t.string('url', 500).notNullable();
    t.string('mime', 80);
    t.integer('size');
    t.string('alt', 255);
    ts(t);
  });

  await knex.schema.createTable('reviews', (t) => {
    t.increments('id');
    t.string('author', 120).notNullable();
    t.integer('rating').notNullable().defaultTo(5);
    t.text('text').notNullable();
    t.string('source', 40).defaultTo('Google');
    t.string('review_date', 32);
    t.string('topic', 40); // shipping | mailbox | spaces | print | general
    t.boolean('is_visible').notNullable().defaultTo(true);
    t.integer('sort_order').notNullable().defaultTo(0);
    ts(t);
  });

  await knex.schema.createTable('projects', (t) => {
    t.increments('id');
    t.string('slug', 160).notNullable().unique();
    t.string('title', 200).notNullable();
    t.string('client', 160);
    t.string('category', 80);
    t.text('summary');
    t.text('body'); // markdown
    t.text('images'); // JSON [url]
    t.boolean('is_published').notNullable().defaultTo(true);
    t.integer('sort_order').notNullable().defaultTo(0);
    ts(t);
  });

  // ---------- Catalog ----------
  await knex.schema.createTable('categories', (t) => {
    t.increments('id');
    t.string('slug', 120).notNullable().unique();
    t.string('name', 120).notNullable();
    t.text('description');
    t.string('image', 500);
    t.integer('sort_order').notNullable().defaultTo(0);
    t.boolean('is_active').notNullable().defaultTo(true);
    ts(t);
  });

  await knex.schema.createTable('products', (t) => {
    t.increments('id');
    t.string('sku', 120).notNullable().unique();
    t.string('slug', 190).notNullable().unique();
    t.string('name', 255).notNullable();
    t.integer('category_id').references('categories.id').onDelete('SET NULL');
    t.string('type', 20).notNullable().defaultTo('retail'); // retail | print | copy | service
    t.decimal('price', 10, 2).notNullable().defaultTo(0);
    t.decimal('compare_at_price', 10, 2);
    t.boolean('taxable').notNullable().defaultTo(true);
    t.text('short_description');
    t.text('description');
    t.text('details');
    t.text('specs');
    t.text('key_features');
    t.text('how_it_works');
    t.text('faq');
    t.text('images'); // JSON [url]
    t.integer('stock_qty');
    t.boolean('track_stock').notNullable().defaultTo(false);
    t.boolean('pickup_available').notNullable().defaultTo(true);
    t.boolean('requires_upload').notNullable().defaultTo(false);
    t.string('upload_hint', 255);
    t.text('options'); // JSON [{name, values:[{label, price_delta}]}]
    t.string('meta_title', 200);
    t.string('meta_description', 400);
    t.string('status', 20).notNullable().defaultTo('active'); // active | hidden | archived
    t.integer('sort_order').notNullable().defaultTo(0);
    t.string('legacy_id', 40);
    ts(t);
  });

  // Space passes (workstation/alcove/meeting) and mailbox plans
  await knex.schema.createTable('plans', (t) => {
    t.increments('id');
    t.string('code', 80).notNullable().unique(); // also the SKU
    t.string('kind', 20).notNullable(); // pass | mailbox
    t.string('category', 30).notNullable(); // workstation | alcove | meeting | mailbox_personal | mailbox_business
    t.string('name', 160).notNullable();
    t.string('tagline', 255);
    t.text('description');
    t.string('unit', 10).notNullable(); // day | hour | month
    t.integer('units').notNullable(); // e.g. 5 (days) / 4 (hours) / 3 (months)
    t.integer('hours_per_unit'); // 8 or 12 for day passes
    t.decimal('price', 10, 2).notNullable();
    t.decimal('compare_at_price', 10, 2);
    t.decimal('setup_fee', 10, 2).defaultTo(0);
    t.string('badge', 60);
    t.boolean('is_pay_as_you_go').notNullable().defaultTo(false); // e.g. Meeting hourly $85
    t.boolean('is_transferable').notNullable().defaultTo(false);
    t.boolean('is_refundable').notNullable().defaultTo(false);
    t.boolean('is_active').notNullable().defaultTo(true);
    t.integer('sort_order').notNullable().defaultTo(0);
    ts(t);
  });

  await knex.schema.createTable('spaces', (t) => {
    t.increments('id');
    t.string('slug', 120).notNullable().unique();
    t.string('name', 160).notNullable();
    t.string('type', 20).notNullable(); // meeting | alcove | workstation | event
    t.string('capacity_label', 80);
    t.integer('capacity').notNullable().defaultTo(1); // people
    t.integer('seats').notNullable().defaultTo(1); // concurrent bookings allowed
    t.integer('guests_allowed').notNullable().defaultTo(0);
    t.text('short_description');
    t.text('description'); // markdown
    t.text('images'); // JSON
    t.text('amenities'); // JSON [string]
    t.decimal('hourly_rate', 10, 2);
    t.boolean('is_bookable').notNullable().defaultTo(true); // false => inquiry only
    t.boolean('requires_approval').notNullable().defaultTo(true);
    t.integer('min_hours').notNullable().defaultTo(1);
    t.string('tour_url', 500);
    t.string('meta_title', 200);
    t.string('meta_description', 400);
    t.boolean('is_active').notNullable().defaultTo(true);
    t.integer('sort_order').notNullable().defaultTo(0);
    ts(t);
  });

  await knex.schema.createTable('closures', (t) => {
    t.increments('id');
    t.integer('space_id').references('spaces.id').onDelete('CASCADE'); // null = whole venue
    t.string('start_at', 32).notNullable();
    t.string('end_at', 32).notNullable();
    t.string('reason', 255);
    ts(t);
  });

  // ---------- Commerce ----------
  await knex.schema.createTable('carts', (t) => {
    t.increments('id');
    t.string('token', 64).notNullable().unique();
    t.integer('customer_id').references('customers.id').onDelete('CASCADE');
    t.text('items').notNullable().defaultTo('[]');
    ts(t);
  });

  await knex.schema.createTable('orders', (t) => {
    t.increments('id');
    t.string('number', 30).notNullable().unique();
    t.integer('customer_id').references('customers.id').onDelete('SET NULL');
    t.string('status', 30).notNullable().defaultTo('pending_payment');
    // pending_payment | paid | processing | ready | completed | cancelled | refunded | partially_refunded
    t.string('fulfillment', 20).notNullable().defaultTo('pickup'); // pickup | delivery | digital
    t.decimal('subtotal', 10, 2).notNullable().defaultTo(0);
    t.decimal('discount', 10, 2).notNullable().defaultTo(0);
    t.decimal('tax', 10, 2).notNullable().defaultTo(0);
    t.decimal('total', 10, 2).notNullable().defaultTo(0);
    t.decimal('refunded_total', 10, 2).notNullable().defaultTo(0);
    t.string('currency', 3).notNullable().defaultTo('USD');
    t.string('email', 190);
    t.string('phone', 40);
    t.text('billing'); // JSON
    t.text('shipping'); // JSON
    t.text('customer_notes');
    t.text('admin_notes');
    t.string('paid_at', 32);
    ts(t);
    t.index(['customer_id']);
    t.index(['status']);
  });

  await knex.schema.createTable('order_items', (t) => {
    t.increments('id');
    t.integer('order_id').notNullable().references('orders.id').onDelete('CASCADE');
    t.string('item_type', 20).notNullable(); // product | plan | booking | fee
    t.integer('ref_id');
    t.string('sku', 120);
    t.string('name', 255).notNullable();
    t.text('options'); // JSON
    t.string('file_url', 500);
    t.integer('qty').notNullable().defaultTo(1);
    t.decimal('unit_price', 10, 2).notNullable();
    t.decimal('line_total', 10, 2).notNullable();
    t.boolean('taxable').notNullable().defaultTo(false);
  });

  await knex.schema.createTable('payments', (t) => {
    t.increments('id');
    t.integer('order_id').references('orders.id').onDelete('SET NULL');
    t.integer('booking_id');
    t.integer('customer_id').references('customers.id').onDelete('SET NULL');
    t.string('provider', 20).notNullable(); // stripe | demo | manual
    t.string('provider_ref', 190);
    t.string('type', 10).notNullable().defaultTo('charge'); // charge | refund
    t.decimal('amount', 10, 2).notNullable();
    t.string('status', 20).notNullable(); // succeeded | pending | failed
    t.string('method_label', 80);
    t.integer('admin_user_id').references('admin_users.id').onDelete('SET NULL');
    t.string('note', 255);
    ts(t);
    t.index(['order_id']);
  });

  // Wallet: passes owned by a customer
  await knex.schema.createTable('customer_passes', (t) => {
    t.increments('id');
    t.integer('customer_id').notNullable().references('customers.id').onDelete('CASCADE');
    t.integer('plan_id').references('plans.id').onDelete('SET NULL');
    t.integer('order_id').references('orders.id').onDelete('SET NULL');
    t.string('category', 30).notNullable(); // workstation | alcove | meeting
    t.string('name', 160).notNullable();
    t.string('unit', 10).notNullable(); // day | hour
    t.integer('hours_per_unit');
    t.decimal('units_total', 8, 2).notNullable();
    t.decimal('units_used', 8, 2).notNullable().defaultTo(0);
    t.boolean('is_transferable').notNullable().defaultTo(false);
    t.string('status', 20).notNullable().defaultTo('active'); // active | exhausted | transferred | void
    t.integer('transferred_to').references('customers.id').onDelete('SET NULL');
    t.integer('transferred_from').references('customers.id').onDelete('SET NULL');
    t.string('transferred_at', 32);
    t.string('expires_at', 32); // null = never (policy: passes do not expire)
    t.string('note', 255);
    ts(t);
    t.index(['customer_id', 'category']);
  });

  await knex.schema.createTable('bookings', (t) => {
    t.increments('id');
    t.string('ref', 20).notNullable().unique();
    t.integer('customer_id').references('customers.id').onDelete('SET NULL');
    t.integer('space_id').references('spaces.id').onDelete('SET NULL');
    t.string('category', 20).notNullable(); // workstation | alcove | meeting | event
    t.string('start_at', 32).notNullable(); // UTC ISO
    t.string('end_at', 32).notNullable();
    t.integer('guests').notNullable().defaultTo(0);
    t.string('payment_mode', 20).notNullable().defaultTo('pass'); // pass | paid | complimentary | quote
    t.decimal('units', 8, 2).notNullable().defaultTo(0); // days or hours consumed
    t.decimal('amount', 10, 2).notNullable().defaultTo(0);
    t.string('status', 20).notNullable().defaultTo('pending');
    // inquiry | quoted | awaiting_payment | pending | approved | declined | cancelled | completed | no_show
    t.string('source', 30).notNullable().defaultTo('web');
    t.text('customer_notes');
    t.text('admin_notes');
    t.string('decline_reason', 255);
    t.string('cancel_reason', 255);
    t.string('cancelled_at', 32);
    t.boolean('credits_restored').notNullable().defaultTo(false);
    t.integer('approved_by').references('admin_users.id').onDelete('SET NULL');
    t.string('approved_at', 32);
    // Event quote / deposit (Spaces Policy §5.4)
    t.decimal('quote_total', 10, 2);
    t.decimal('quote_fnb', 10, 2);
    t.decimal('deposit_amount', 10, 2);
    t.decimal('balance_amount', 10, 2);
    t.string('deposit_paid_at', 32);
    t.string('balance_paid_at', 32);
    t.string('balance_due_at', 32);
    t.integer('order_id').references('orders.id').onDelete('SET NULL');
    ts(t);
    t.index(['space_id', 'start_at']);
    t.index(['customer_id']);
    t.index(['status']);
  });

  await knex.schema.createTable('booking_allocations', (t) => {
    t.increments('id');
    t.integer('booking_id').notNullable().references('bookings.id').onDelete('CASCADE');
    t.integer('pass_id').notNullable().references('customer_passes.id').onDelete('CASCADE');
    t.decimal('units', 8, 2).notNullable();
  });

  // Mailbox subscriptions
  await knex.schema.createTable('subscriptions', (t) => {
    t.increments('id');
    t.integer('customer_id').notNullable().references('customers.id').onDelete('CASCADE');
    t.integer('plan_id').references('plans.id').onDelete('SET NULL');
    t.integer('order_id').references('orders.id').onDelete('SET NULL');
    t.string('kind', 20).notNullable(); // personal | business
    t.string('mailbox_number', 20);
    t.string('business_name', 160);
    t.string('status', 20).notNullable().defaultTo('pending_setup'); // pending_setup | active | expired | cancelled
    t.string('start_date', 10).notNullable(); // YYYY-MM-DD
    t.string('end_date', 10).notNullable();
    t.boolean('auto_renew').notNullable().defaultTo(true);
    t.string('id_verified_at', 32);
    t.text('authorized_names'); // JSON [string] people allowed to collect
    ts(t);
    t.index(['customer_id']);
  });

  await knex.schema.createTable('mail_items', (t) => {
    t.increments('id');
    t.integer('subscription_id').notNullable().references('subscriptions.id').onDelete('CASCADE');
    t.integer('customer_id').references('customers.id').onDelete('SET NULL');
    t.string('item_type', 20).notNullable().defaultTo('package'); // letter | package | large_package
    t.string('carrier', 40);
    t.string('tracking', 120);
    t.string('received_at', 32).notNullable();
    t.string('status', 20).notNullable().defaultTo('awaiting_pickup'); // awaiting_pickup | picked_up | forwarded | returned
    t.string('picked_up_at', 32);
    t.string('notes', 255);
    t.integer('logged_by').references('admin_users.id').onDelete('SET NULL');
    ts(t);
  });

  // Inquiries, design requests, quote requests, forwarding requests
  await knex.schema.createTable('requests', (t) => {
    t.increments('id');
    t.string('ref', 20).notNullable().unique();
    t.string('type', 30).notNullable(); // space_inquiry | design | shipping_quote | packing_quote | contact | forwarding
    t.integer('customer_id').references('customers.id').onDelete('SET NULL');
    t.string('name', 160);
    t.string('email', 190);
    t.string('phone', 40);
    t.text('data'); // JSON
    t.text('files'); // JSON [url]
    t.string('status', 20).notNullable().defaultTo('new'); // new | in_progress | quoted | closed
    t.integer('assigned_to').references('admin_users.id').onDelete('SET NULL');
    t.text('admin_notes');
    ts(t);
  });

  await knex.schema.createTable('notification_templates', (t) => {
    t.increments('id');
    t.string('event', 60).notNullable();
    t.string('channel', 10).notNullable(); // email | sms | inapp
    t.string('audience', 10).notNullable().defaultTo('customer'); // customer | admin
    t.string('subject', 255);
    t.text('body').notNullable();
    t.string('description', 255);
    t.boolean('is_active').notNullable().defaultTo(true);
    ts(t);
    t.unique(['event', 'channel', 'audience']);
  });

  await knex.schema.createTable('notifications', (t) => {
    t.increments('id');
    t.integer('customer_id').references('customers.id').onDelete('CASCADE');
    t.integer('admin_user_id').references('admin_users.id').onDelete('CASCADE');
    t.string('channel', 10).notNullable();
    t.string('event', 60).notNullable();
    t.string('to_address', 190);
    t.string('subject', 255);
    t.text('body');
    t.string('status', 20).notNullable(); // sent | simulated | failed | skipped
    t.text('error');
    t.string('dedupe_key', 190).unique();
    t.string('related_type', 30);
    t.integer('related_id');
    t.string('read_at', 32);
    ts(t);
    t.index(['customer_id', 'channel']);
  });

  await knex.schema.createTable('newsletter_subscribers', (t) => {
    t.increments('id');
    t.string('email', 190).notNullable().unique();
    ts(t);
  });

  await knex.schema.createTable('audit_log', (t) => {
    t.increments('id');
    t.integer('admin_user_id').references('admin_users.id').onDelete('SET NULL');
    t.string('action', 60).notNullable();
    t.string('entity', 40);
    t.integer('entity_id');
    t.text('details');
    ts(t);
  });
};

exports.down = async function (knex) {
  const tables = [
    'audit_log', 'newsletter_subscribers', 'notifications', 'notification_templates', 'requests',
    'mail_items', 'subscriptions', 'booking_allocations', 'bookings', 'customer_passes', 'payments',
    'order_items', 'orders', 'carts', 'closures', 'spaces', 'plans', 'products', 'categories', 'projects',
    'reviews', 'media', 'menus', 'page_blocks', 'pages', 'password_resets', 'customers', 'admin_users', 'settings',
  ];
  for (const t of tables) await knex.schema.dropTableIfExists(t);
};
