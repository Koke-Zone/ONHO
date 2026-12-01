#!/usr/bin/env python3
"""
Builds src/db/seed/data/*.json from the crawl of https://1homeoffice.com (Dec 1, 2026).
Text is lifted verbatim from the live pages; structure is re-composed into CMS blocks.
Run:  python3 tools/build_seed.py /path/to/crawl
"""
import json, re, sys, os
from urllib.parse import quote

CRAWL = sys.argv[1] if len(sys.argv) > 1 else '/home/claude/crawl'
OUT = os.path.join(os.path.dirname(__file__), '..', 'src', 'db', 'seed', 'data')
os.makedirs(OUT, exist_ok=True)

NS = 'https://6389585.app.netsuite.com/c.6389585'
DEV = NS + '/SSP%20Applications/NetSuite%20Inc.%20-%20SCA%202026.1.0/Development/img'
SCA = 'https://1homeoffice.com/sca-dev-2026-1-0/img'
I = 'https://1homeoffice.com/images'
TEL = 'tel:+18008606947'
TOUR = 'https://my.matterport.com/show/?m=G5KEkombKJr'


def fix_url(u):
    if not u:
        return u
    u = u.strip()
    if u.startswith('/core/'):
        u = 'https://1homeoffice.com' + u
    u = u.replace('https://1homeoffice.com//core', 'https://1homeoffice.com/core')
    u = u.replace('sca-dev-2026-1-0//img', 'sca-dev-2026-1-0/img')
    return quote(u, safe=':/?&=%#.-_~+,()!*;@')


def raw(name):
    return open(os.path.join(CRAWL, 'md', name + '.md'), encoding='utf-8').read()


def body(name):
    return raw(name).split('\n## IMAGES')[0]


def images(name):
    t = raw(name)
    part = t.split('\n## IMAGES\n')[1].split('\n## BGS')[0]
    return [fix_url(l.split(' | ')[0]) for l in part.split('\n') if l.strip()]


def img(name, needle):
    for u in images(name):
        if needle in u:
            return u
    t = raw(name)
    m = re.search(r'url\("([^"]*' + re.escape(needle) + r'[^"]*)"\)', t)
    if m:
        return fix_url(m.group(1))
    raise KeyError(f'{needle} not in {name}')


def strip_md_imgs(t):
    t = re.sub(r'!\[[^\]]*\]\([^)]*\)', '', t)
    return t


def section(text, heading, until_levels=(1, 2, 3, 4)):
    """Return text after a heading line that contains `heading` up to the next heading of the given levels."""
    lines = text.split('\n')
    start = None
    for i, l in enumerate(lines):
        if l.lstrip('#').strip().replace('  ', ' ').startswith(heading) and l.startswith('#'):
            start = i + 1
            break
    if start is None:
        raise KeyError(f'heading {heading!r} not found')
    out = []
    for l in lines[start:]:
        m = re.match(r'^(#+) ', l)
        if m and len(m.group(1)) in until_levels:
            break
        out.append(l)
    return '\n'.join(out).strip()


def paras(t):
    t = strip_md_imgs(t)
    ps = [re.sub(r'\s*\n\s*', ' ', p).strip() for p in re.split(r'\n\s*\n', t)]
    return [p for p in ps if p and not p.startswith('[') and p not in ('‹', '›', '‹›')]


def clean_md(t):
    t = strip_md_imgs(t)
    t = re.sub(r'\n{3,}', '\n\n', t)
    t = t.replace('•', '-')
    t = re.sub(r'\*\*[ \t]{2,}', '** ', t)
    return t.strip()


def faq(text):
    """Parse 'Question?\n\nAnswer...' pairs."""
    items, q, a = [], None, []
    for block in re.split(r'\n\s*\n', strip_md_imgs(text)):
        b = block.strip()
        if not b:
            continue
        one = ' '.join(b.split())
        is_q = one.endswith('?') and len(one) < 160 and not one.startswith(('-', '*', '•')) and '\n' not in b.strip()
        if is_q:
            if q:
                items.append({'q': q, 'a': clean_md('\n\n'.join(a))})
            q, a = one, []
        elif q:
            a.append(b)
    if q:
        items.append({'q': q, 'a': clean_md('\n\n'.join(a))})
    return items


def faq_of(name, heading='Frequently Asked Questions'):
    t = body(name)
    i = t.find('### ' + heading)
    if i < 0:
        i = t.find(heading)
    t = t[i:].split('\n', 1)[1]
    # drop intro paragraph
    parts = re.split(r'\n\s*\n', t.strip(), maxsplit=1)
    intro = parts[0].strip()
    items = faq(parts[1] if len(parts) > 1 else '')
    return intro, items


def B(type_, **data):
    return {'type': type_, 'data': data}


TRUST = B('trust_strip', items=[
    {'icon': NS + '/images/All-In-One-Convenience.svg', 'label': 'All-In-One Convenience'},
    {'icon': NS + '/images/Established-Since-1990.svg', 'label': 'Established Since 1990'},
    {'icon': NS + '/images/Dedicated-Client-Support.svg', 'label': 'Dedicated Client Support'},
    {'icon': NS + '/images/Quality-You-Can-Trust.svg', 'label': 'Quality You Can Trust'},
    {'icon': NS + '/images/Local-NYC-Experts.svg', 'label': 'Local NYC Experts'},
])
REVIEWS = B('reviews', title='Trusted By Thousands Of Local Customers', intro='Real words from people who count on us for calm, consistency, and service that actually shows up.', limit=10)
PACK_BADGES = B('trust_strip', items=[
    {'icon': NS + '/images/Strong-Durable-packing-material-1.png', 'label': 'Strong & Durable Packing Materials'},
    {'icon': NS + '/images/safely-load-transfer.png', 'label': 'Safety-First Load Transfer'},
    {'icon': NS + '/images/real-time-shipment-tracking-1.png', 'label': 'Real-Time Shipment Tracking'},
    {'icon': NS + '/images/trusted-carrier-options-1.png', 'label': 'Trusted Carrier Options'},
    {'icon': NS + '/images/professional-packing-standard-.png', 'label': 'Professional Packing Standards'},
])
MAIL_BADGES = B('trust_strip', items=[
    {'icon': NS + '/images/Street-Address.png', 'label': 'Real NYC Street Address'},
    {'icon': NS + '/images/all-carrier-package-acceptance.png', 'label': 'All-carrier Package Acceptance'},
    {'icon': NS + '/images/Mail-and-parcel.png', 'label': 'Mail & Parcel Holding'},
    {'icon': NS + '/images/Optional-Mail-Forwarding-1.png', 'label': 'Optional Mail Forwarding'},
    {'icon': NS + '/images/Business-verification-process-1.png', 'label': 'Business Verification Support'},
])
CARRIERS = B('logos', title='Authorized Shipping Partners', text="For decades, our Chelsea community has relied on us to ship what matters most. That's why we partner only with carriers known for their care and reliability, including UPS, FedEx, DHL, and USPS, ensuring every shipment is handled with precision and care.", items=[
    {'image': DEV + '/ups-logo.png', 'alt': 'UPS'}, {'image': DEV + '/fedex-Logo.png', 'alt': 'FedEx'}, {'image': DEV + '/dhl-Logo.png', 'alt': 'DHL'},
    {'image': DEV + '/usps-Logo.png', 'alt': 'USPS'}, {'image': DEV + '/amazon-hub-logo.png', 'alt': 'Amazon Hub'}])

pages = []


def page(slug, title, meta_title, meta_desc, blocks):
    pages.append({'slug': slug, 'title': title, 'meta_title': meta_title, 'meta_description': meta_desc, 'blocks': blocks})


def meta(name):
    t = raw(name)
    title = re.search(r'^TITLE: (.*)$', t, re.M).group(1).strip()
    desc = re.search(r'^DESC: (.*)$', t, re.M).group(1).strip()
    return title.replace('​', ''), desc


# ---------------------------------------------------------------- HOME
home_md = body('home')
hfaq_intro, hfaq = faq_of('home')
page('', 'Home', *meta('home'), [
    B('hero_slider', autoplay_seconds=7, slides=[
        {'title': 'Personal and', 'title_accent': 'Business Logistics', 'text': 'Print, pack, ship, scan, and manage your mails with reliable support in the heart of New York – Chelsea.', 'media': SCA + '/Homepage-Slider-img-1.webp', 'cta1_label': 'View Our Services', 'cta1_url': '#services', 'cta2_label': 'Call Now', 'cta2_url': TEL},
        {'title': 'Your Trusted', 'title_accent': 'Shipping Partner', 'text': 'Safe handling for fragile, urgent and high value shipments with trusted carrier support.', 'media': SCA + '/Homepage-Slider-Video-2.mp4', 'cta1_label': 'Explore Pack & Ship', 'cta1_url': '/pack-ship', 'cta2_label': 'Get a Shipping Quote', 'cta2_url': '/pack-ship#quote'},
        {'title': 'Precision Packing', 'title_accent': 'Expert Handling', 'text': 'Professional packing and shipping support for fragile, oversized, antique and high-value items.', 'media': SCA + '/Homepage-Slider-Video-3.mp4', 'cta1_label': 'Request Packing Support', 'cta1_url': '/professional-packaging-services#quote', 'cta2_label': 'Check Shipping Options', 'cta2_url': '/shipping-options'},
        {'title': 'Print on Demand', 'title_accent': 'Same Day Delivery', 'text': 'Same-day production without sacrificing quality — every print designed to command attention.', 'media': SCA + '/Homepage-Slider-Video-4.mp4', 'cta1_label': 'Order Same-Day Print', 'cta1_url': '/printed-poster', 'cta2_label': 'Get Design Help', 'cta2_url': '/design'},
        {'title': 'Your Vision', 'title_accent': 'Printed Big', 'text': 'From simple ideas to polished posters, bring your message to life with professional design and print support.', 'media': SCA + '/Homepage-Slider-Video-5.mp4', 'cta1_label': 'Print in High Quality', 'cta1_url': '/printed-poster', 'cta2_label': 'View Premium Finishes', 'cta2_url': 'https://visualmagic.ai/poster-prints/'},
        {'title': 'Managed Mail', 'title_accent': 'Packaged Logistics', 'text': 'Premium Chelsea mailbox services with trusted mail handling, secure storage, and organized support for business and personal needs.', 'media': SCA + '/Homepage-Slider-img-6.png', 'cta1_label': 'Get Individual Plan', 'cta1_url': '/personal-mailboxes', 'cta2_label': 'Get Business Plan', 'cta2_url': '/business-mailboxes'},
        {'title': 'Work Better', 'title_accent': 'By Design', 'text': 'Step into a refined business environment designed for focus, productivity, and thoughtful support.', 'media': SCA + '/Homepage-Slider-img-7.webp', 'cta1_label': 'Book a Meeting Room', 'cta1_url': '/plans/meetingpass', 'cta2_label': 'Explore The Space', 'cta2_url': TOUR},
        {'title': 'Inspiration', 'title_accent': 'From Quiet', 'text': 'Quiet, private work areas designed to support focus, productivity, and a calmer way to work.', 'media': SCA + '/Homepage-Slider-img-8.webp', 'cta1_label': 'Get a Day Pass', 'cta1_url': '/plans/daypass', 'cta2_label': 'Give Us a Call', 'cta2_url': TEL},
        {'title': 'Take Time', 'title_accent': 'To Relax', 'text': 'An open-air setting in Chelsea designed for intimate moments, relaxed conversations, and memorable experiences.', 'media': SCA + '/Homepage-Slider-img-9.webp', 'cta1_label': 'Host Your Event', 'cta1_url': '/inquire?type=event', 'cta2_label': 'Tour The Space', 'cta2_url': TOUR},
        {'title': 'Privacy Is The', 'title_accent': 'Ultimate Luxury', 'text': 'Bring your team or guests together in one of Chelsea’s most distinctive indoor-outdoor spaces.', 'media': SCA + '/Homepage-Slider-img-10.jpg', 'cta1_label': 'Book Now', 'cta1_url': '/inquire?type=event', 'cta2_label': 'Take the Virtual Tour', 'cta2_url': TOUR},
    ]),
    TRUST,
    B('intro_split', eyebrow='Who We Are', title='Real Hands-On', body='We provide virtual services, but we are not virtual people – we’re your hands-on local partner in productivity, creativity, and professional presence.\n\nFounded in the heart of Chelsea, New York, we began with one simple idea: help people and businesses get things done — faster, smarter, and with a personal touch that feels like community, not just commerce.\n\nFor decades we’ve been the trusted go-to hub for entrepreneurs, freelancers, small businesses, artists, and professionals who need more than just a virtual service.', images=[{'src': DEV + f'/Who-we-are-{n}.' + ('webp' if n == 1 else 'png'), 'alt': f'1HomeOffice workspace interior {n}'} for n in range(1, 7)], cta1_label='About Us', cta1_url='/about-us', tone='white'),
    B('feature_grid', eyebrow='Our Services', title="Everything You Need, All In One Place", intro="Bring the work that's urgent, unfinished, or time-sensitive. We help you move it forward today. At 1HomeOffice, designing, copying, shipping, mail, and marketing don't live in silos. They work together. That means fewer handoffs, fewer mistakes, and faster results when timing matters.", style='image', columns='3', tone='cream', items=[
        {'image': I + '/Copy_01.jpg', 'title': 'Copy', 'text': 'Moving your work with effortless momentum. Whether you are using our self-service stations or partnering with our staff for complex collating and finishing, we ensure every scan and copy is handled with care and precision.', 'link_label': 'Order Copies', 'link_url': '/copy'},
        {'image': NS + '/images/personal-mailboxes-1.webp', 'title': 'Design', 'text': 'From postcards to full digital print materials, we ensure your files are expertly designed and prepared. Review everything before printing so your idea moves smoothly from concept to a polished piece without production delays.', 'link_label': 'Request a Design', 'link_url': '/design'},
        {'image': NS + '/images/poster.webp', 'title': 'Poster', 'text': 'Upload your favorite memory, refine and customize it to your preference, and we print it as a premium poster with rich color and crisp detail. Each order is carefully packed, shipped, and delivered with the trusted care of 1HomeOffice.', 'link_label': 'Print a Poster', 'link_url': '/printed-poster'},
        {'image': NS + '/images/Pack-and-Ship-scaled.webp', 'title': 'Pack and Ship', 'text': 'We pack with precision to secure items and ship with absolute care. From delicate items to complex, custom-sized pieces, every shipment is protected, documented, and guided to its destination with dependable, end-to-end oversight you can trust every time.', 'link_label': 'Ship With Us', 'link_url': '/pack-ship'},
        {'image': NS + '/images/1-1-home_11zon-1-4.webp', 'title': 'Mailboxes', 'text': 'A prestigious New York City street address with a dedicated team watching over your mail. We receive, log, and securely store every delivery from USPS, FedEx, UPS, DHL, and other major carriers, ensuring you never miss a package or face carrier limitations again.', 'link_label': 'Rent a Mailbox', 'link_url': '/mailboxes'},
        {'image': SCA + '/Homepage-Slider-img-7.webp', 'title': 'Inspired Spaces', 'text': 'Our spaces provide calm environments for focused work, credible meetings, and thoughtful gatherings. Natural light, composed layouts, and quiet separation from street noise create a productive environment where meaningful work moves forward with clarity.', 'link_label': 'Book a Space', 'link_url': '/inspired'},
    ]),
    B('product_strip', eyebrow='Office Retail', title='Boxes, Mailers & Everyday Shipping Supplies', intro='Pick up in Chelsea or order ahead — the essentials for packing, mailing and everyday office work.', tabs='envelopes,boxes,tapes,bubble-wraps,tubes', limit=12, cta1_label='Shop All Supplies', cta1_url='/office'),
    CARRIERS,
    B('spaces_showcase', eyebrow='1HomeOffice Inspired Spaces', title='Coworking & Event Spaces In Chelsea', intro='At 1HomeOffice Inspired Spaces, we offer a bright, modern space in Chelsea for work, meetings, or small events. Our location at 245 8th Avenue is calm, creative, and easy to use. With clean coworking rooms, meeting rooms, and event spaces, we make every booking simple and stress free.', types='event,meeting,alcove,workstation', cta1_label='Explore Inspired Spaces', cta1_url='/inspired'),
    B('resources', eyebrow='Resources', title='Everything Set Up And Ready When You Arrive', intro='1HomeOffice inspired spaces is designed to remove friction & distraction so work, meetings, and gatherings can happen with focus and ease. The space combines natural light, quiet separation from street noise, and configurable layouts that support serious work, thoughtful conversation, and creative use. Everything is set up to feel intentional, calm & ready when you arrive.', footnote='Some resources are provided at a nominal charge & require prior arrangement.'),
    B('projects_grid', eyebrow='Real Work, Finished Right Here In Chelsea', title='Our Work, Up Close', intro="Real jobs for real neighbours. From a single print to full events, see how we've helped people and local businesses around Chelsea get their work done. Behind every finished piece is a small story: what the customer needed, what got in the way, and how we worked around it.", limit=4, cta1_label='View Our Work', cta1_url='/portfolio'),
    REVIEWS,
    B('contact_block', title='Get In Touch', text='Need help with designing, shipping, copying, packing, coworking, or room bookings at 1HomeOffice Chelsea? We offer fast, reliable support. Same day printing, secure pack and ship, coworking setups, and room bookings for meetings or events. Visit us at 245 8th Avenue, Chelsea, NY or contact us anytime.', show_map=True, cta1_label='Book a Pass', cta1_url='/plans/daypass', cta2_label='Inquire Now', cta2_url='/inquire'),
    B('faq', title='Frequently Asked Questions', intro=hfaq_intro, items=hfaq),
])

# ---------------------------------------------------------------- COPY
page('copy', 'Copy', *meta('copy'), [
    B('copy_configurator', title='Copy & Print Service', text='Upload your document, choose your finish and pick it up in Chelsea — or ask us to deliver it. Every job is reviewed by our team before it prints.', images=[{'src': I + '/Copy_of_DSC_0116_1.png'}] + [{'src': I + f'/Copy_0{n}.jpg'} for n in range(1, 5)]),
    TRUST,
    B('tabs', eyebrow='Konica Minolta Bizhub C450i', title='Professional Output, Every Page', items=[
        {'label': 'Details', 'title': 'Details', 'body': 'Our Konica Minolta Bizhub C450i delivers sharp, stable output for small and high-volume jobs. Every page prints cleanly — no streaks, faint areas, or crooked margins like home printers often produce. We can also securely store your documents for future reprints through our managed cloud system.', 'image': NS + '/images/Copy-Services-by-Konica-Minolta-Printing-Machine.jpg'},
        {'label': 'Specifications', 'title': 'Specifications', 'body': 'High-speed 45 ppm copying, accurate duplexing, precise color control, and finishing options including stapling, collating, and hole-punching. Supports scan-to-email, USB, FTP, SMB, and cloud. Built to eliminate copy errors and reduce wasted time on reprints.', 'image': NS + '/images/Copy-Services-by-Konica-Minolta-Printing-Machine-2.jpg'},
        {'label': 'Copying Made Easier', 'title': 'Copying Made Easier', 'body': "Whether you're preparing class notes, legal documents, business packets, or multi-page reports, we streamline the entire process. Upload your files or walk in for self-service or staff-assisted copying, and our specialists ensure clean, accurate results without wasted time.\n\n**Perfect For:**\n\n- Multi-set packets\n- Class assignments + research notes\n- Legal + real estate documents\n- Manuals, guides + handouts\n- Personal records + forms\n\n**Delivery options:** Choose local courier delivery within NYC or nationwide shipping with live tracking for time-sensitive jobs.", 'image': NS + '/images/Copy-Services-by-Konica-Minolta-Printing-Machine-1.jpg'},
    ]),
    B('feature_grid', title='Why Our Copy Service?', style='icon', columns='3', tone='cream', items=[
        {'title': 'Simple Pricing For All Pages', 'text': 'Clear rates with absolutely no hidden fees, ensuring professional-quality copies delivered always without unpredictable costs today.'},
        {'title': 'Self-Service Or Staff-Assisted', 'text': 'Use our fast self-service copier for quick jobs, or let our team handle your complex, large, or time-sensitive documents to copy in Chelsea.'},
        {'title': 'Professional Copy Quality', 'text': 'Commercial-grade equipment delivers sharp, consistent output, ensuring clean, reliable results for all small and large jobs.'},
    ]),
    B('intro_split', title='Fast Help for Any Copy Job', body='Whether you need a few quick pages or a full multi-set packet, we ensure everything is printed clearly, collated correctly, and finished on time. Our team reviews your files before printing to avoid mistakes and save you time on deadline-driven work.\n\nWe also offer fast local courier delivery and nationwide shipping with live tracking, so your documents arrive exactly when you need them.', images=[{'src': I + '/Copy_02.jpg', 'alt': 'Copy service at 1HomeOffice'}], cta1_label='Start a Copy Order', cta1_url='#order', tone='white'),
    REVIEWS,
])

# ---------------------------------------------------------------- DESIGN
dfaq_intro, dfaq = faq_of('design')
seen = set(); dfaq = [x for x in dfaq if not (x['q'] in seen or seen.add(x['q']))]
page('design', 'Design', *meta('design'), [
    B('hero', style='split', title='Professional Design Solutions', title_accent='That Elevate Your Brand', text='Whether starting from scratch or refining existing files, we create marketing materials that look exceptional and print flawlessly.', media=NS + '/images/personal-mailboxes-1.webp', cta1_label='Request a Design', cta1_url='#design-form', cta2_label='Need Assistance? Call Us', cta2_url=TEL),
    B('intro_split', title='Creative Design Backed By Print Expertise', body='Good design does more than look attractive — it builds trust, communicates clearly, and makes your business feel established. We provide professional design services for businesses that want reliable, high-quality marketing materials. From brand-new concepts to redesigns and file corrections, we ensure everything is visually strong and technically prepared for flawless production.', bullets=[{'text': 'Dedicated Support Times'}, {'text': 'Print-Ready Workflow'}, {'text': 'Fast Turnaround'}], images=[{'src': NS + '/images/Print-Ready-Workflow.png', 'alt': 'Print-ready workflow'}], tone='white'),
    B('feature_grid', eyebrow='Small Fixes or Full Redesign', title="We've Got Your Project Covered", intro='Whether you need a minor adjustment or a full visual refresh, we ensure your marketing materials are professionally designed and technically sound.', style='numbered', columns='4', tone='cream', items=[
        {'title': 'From-Scratch Design', 'text': 'We create custom marketing materials tailored to your brand, goals, and audience, built entirely from the ground up.'},
        {'title': 'Redesign & Improvements', 'text': 'Already have a design? We refine layouts, enhance visuals, and modernize your materials for a stronger impact.'},
        {'title': 'File Corrections', 'text': 'We fix sizing, alignment, resolution, and formatting issues to eliminate common design and production problems.'},
        {'title': 'Production-Ready Delivery', 'text': 'Final files delivered clean, organized, and properly prepared, ready to use without last-minute stress.'},
    ]),
    B('steps', title='How It Works', items=[
        {'title': 'Submit Your Request', 'text': 'Tell us what you need in the form.'},
        {'title': 'We Review & Quote', 'text': 'We assess your files or project and provide clear pricing.'},
        {'title': 'Design & Revisions', 'text': 'We create or improve your design and send proofs.'},
        {'title': 'Final Approval', 'text': 'Once approved, we deliver production-ready files.'},
    ]),
    B('form', eyebrow='Ready to Design?', title='Tell Us About Your Project', intro='Four short steps — design, print, your details and proof preferences. We reply with a clear quote, usually the same business day.', form='design'),
    B('faq', title='Frequently Asked Questions', intro=dfaq_intro, items=dfaq),
])

# ---------------------------------------------------------------- PRINTED POSTER
pp = body('printed-poster')
choose = section(pp, 'Choosing the Right Print') if '### Choosing the Right Print' in pp or '## Choosing the Right Print' in pp else ''
page('printed-poster', 'Printed Posters', *meta('printed-poster'), [
    B('hero_slider', autoplay_seconds=6, slides=[
        {'title': 'Made By You', 'title_accent': 'Turned Into Magic', 'text': 'Your images reimagined with AI, crafted to perfection, and delivered with care.', 'media': NS + '/images/main-Layer-3.png', 'cta1_label': 'Customize Your Photo', 'cta1_url': 'https://visualmagic.ai/', 'cta2_label': 'Shop Matte Prints', 'cta2_url': '/office/prints'},
        {'title': 'Your Vision', 'title_accent': 'Printed Bold', 'text': 'Turn your image into premium posters crafted to stand out with vivid, clean detail.', 'media': NS + '/images/Untitled-design.png', 'cta1_label': 'Create Posters', 'cta1_url': 'https://visualmagic.ai/poster-prints/'},
        {'title': 'Your Story', 'title_accent': 'Captured Forever', 'text': 'Printed as premium photographic prints with sharp detail and a clean, modern finish.', 'media': NS + '/images/Untitled-design-8.png', 'cta1_label': 'Create Photographic Prints', 'cta1_url': 'https://visualmagic.ai/photographic-prints'},
        {'title': 'Own The Wall', 'title_accent': 'Made Iconic', 'text': 'Your photo transformed into museum-grade large wall art with unmistakable visual impact.', 'media': NS + '/images/main-image-layer-2-large-wall-art.png', 'cta1_label': 'Create Large Wall Art', 'cta1_url': 'https://visualmagic.ai/large-wall-art/'},
    ]),
    B('intro_split', title='From Your Moments to Your Walls', body="Your photos hold meaning — memories, emotions, and pieces of your world.\n\nWe transform those images into premium prints through a refined process that elevates detail, enriches color, and prepares your file for the format you choose, whether it's a poster, photographic print, or large wall piece.\n\nCrafted with Visual Magic and delivered with the care of 1HomeOffice, each print arrives ready to live in your space with intention and quality.", images=[{'src': NS + '/images/Untitled-design-9.png', 'alt': 'Gallery visitor'}], tone='white'),
    B('video', title='See It Come Together', src=DEV + '/Poster-Video.mp4', poster=NS + '/images/main-Layer-3.png'),
    B('steps', title='How Visual Magic AI Does the Impossible', items=[
        {'title': 'Upload Your Image', 'text': 'Start with your favorite photo.', 'image': DEV + '/upload-your-image.png'},
        {'title': 'AI Upscaling and Enhancement', 'text': 'AI sharpens, refines, and optimizes for print clarity.', 'image': DEV + '/ai-upscaling.gif'},
        {'title': 'Configure Your Print', 'text': 'Choose your size, stock, finish, and frame.', 'image': DEV + '/configure-your-print.webp'},
        {'title': 'Preview and Refine', 'text': 'See a realistic preview before finalizing.', 'image': DEV + '/Preview-Refine.webp'},
        {'title': 'Precision Printing', 'text': 'Produced with advanced technology by Visual Magic.', 'image': DEV + '/Precision-Printing.webp'},
        {'title': 'Delivered with Care', 'text': 'Handled, packaged, and installed the same day by 1HomeOffice.', 'image': DEV + '/Delivered-with-care.jpg'},
    ]),
    B('feature_grid', title='What You Can Print', intro='Beautifully printed memories, made to last.', style='image', columns='3', tone='cream', items=[
        {'image': NS + '/images/Untitled-design-2-2.webp', 'title': 'Photographic Prints', 'text': 'Your image, printed with crisp detail and vibrant color.', 'link_label': 'Create Photographic Prints', 'link_url': 'https://visualmagic.ai/photographic-prints'},
        {'image': NS + '/images/poster.webp', 'title': 'Posters', 'text': 'Make your walls unforgettable with scale and clarity.', 'link_label': 'Create Posters', 'link_url': 'https://visualmagic.ai/poster-prints/'},
        {'image': NS + '/images/wall-art.webp', 'title': 'Large Wall Art', 'text': 'Museum-grade scale for the wall that deserves it.', 'link_label': 'Create Large Wall Art', 'link_url': 'https://visualmagic.ai/large-wall-art/'},
    ]),
    B('product_strip', eyebrow='Ready to Order Here', title='Matte Prints & Postcards', intro='Upload a photo and pick it up in Chelsea — matted art prints and printed postcards, produced in-house.', category='prints', limit=12, cta1_label='See All Prints', cta1_url='/office/prints'),
    B('feature_grid', title='Why Visual Magic is Different', style='icon', columns='3', tone='white', items=[
        {'title': t, 'text': x} for t, x in [
            ('Custom Sizes & Materials', 'Tailored dimensions and premium finishes for any space.'), ('Enhanced Today', 'AI instantly refines your image for clarity, color, and print perfection.'),
            ('Flexible Quantities', 'From one print to full rollouts — with easy reorders anytime.'), ('Printed Today', 'High-definition production, completed the same day.'),
            ('Secure Payments', '256-bit SSL encrypted checkout for safe, trusted transactions.'), ('Packed Today', 'Carefully secured to protect every edge and detail.'),
            ('Made in America', 'Every order is produced and fulfilled locally.'), ('Installed Today', 'Delivered and professionally installed within hours.'),
            ('True-to-Screen Color', 'Calibrated printing for accurate color reproduction.')]]),
    B('tabs', eyebrow='Choosing the Right Print', title='Start With Where The Print Will Go', intro='A family photo on a desk, a poster for an event, and a large piece over a sofa each need a different size and layout. Use the tips below to choose a format and prepare your image before you order.', items=[]),
    B('cta_banner', title='Ready To Transform Your Walls?', text='Upload a favourite photo and let Visual Magic and 1HomeOffice take it from screen to wall.', image=NS + '/images/main-image-layer-2-large-wall-art.png', cta1_label='Customize Your Photo', cta1_url='https://visualmagic.ai/'),
])
# fill Choosing-the-Right-Print tabs from the captured guide text
gparts = json.load(open(os.path.join(CRAWL, 'poster_guide.json')))['parts']
tabs, cur = [], None
for part in gparts:
    if part.startswith('## '):
        label = part[3:].strip()
        if label == 'Choosing the Right Print':
            continue
        cur = {'label': label, 'title': label, 'body': ''}
        tabs.append(cur)
    elif cur is not None:
        cur['body'] = (cur['body'] + '\n\n' + part).strip()
pages[-1]['blocks'][8]['data']['items'] = tabs

# ---------------------------------------------------------------- OFFICE RETAIL
of_intro, of_faq = faq_of('office-retail')
page('office-retail', 'Office Retail', *meta('office-retail'), [
    B('hero', style='split', eyebrow='Holiday Packing Season', title='Even Elves', title_accent='Deserve A Break', text="Santa's Got the Magic. We've Got the Packaging and Shipping Essentials Covered.", media=NS + '/images/Office-retail-1.webp', cta1_label='Explore Now', cta1_url='/office', cta2_label='Pack & Ship With Us', cta2_url='/pack-ship'),
    B('intro_split', title='Essential Supplies for Every Office & Shipping Need', body='From everyday office tasks to secure shipping, our range of envelopes, office tapes, packing boxes, and bubble wraps ensures your work stays organized, protected, and efficient. Designed for reliability, convenience, and durability, these supplies are perfect for all businesses of all sizes.', bullets=[{'text': 'Durable Materials'}, {'text': 'Secure Protection'}, {'text': 'All-in-One Convenience'}, {'text': 'Time & Cost Efficient'}], images=[{'src': NS + '/images/Untitled-design-14.png', 'alt': 'Business-ready supplies'}], tone='white'),
    B('trust_strip', items=[
        {'icon': NS + '/images/Untitled-design-14.png', 'label': 'Business-Ready Supplies'}, {'icon': NS + '/images/Trust-Quality.png', 'label': 'Trusted Quality Materials'},
        {'icon': NS + '/images/Smart-and-Cost-Effective.png', 'label': 'Smart & Cost-Effective'}, {'icon': NS + '/images/Secure-Box-.png', 'label': 'Secure Packing Solutions'},
        {'icon': NS + '/images/One-Stop-Office.png', 'label': 'One-Stop Office & Packaging'}]),
    B('category_grid', title='Your Complete Office & Packaging Hub', intro='Explore our wide range of envelopes, office tapes, shipping boxes, and bubble wraps designed to keep your documents and products safe, organized, and ready for every task.', items=[
        {'image': NS + '/images/2-3.webp', 'title': 'Boxes', 'url': '/office/boxes'}, {'image': NS + '/images/3-4.webp', 'title': 'Tubes', 'url': '/office/tubes'},
        {'image': NS + '/images/1-4.webp', 'title': 'Tapes', 'url': '/office/tapes'}, {'image': NS + '/images/resized_image_2.png', 'title': 'Paper Ream', 'url': '/office/paper-ream'},
        {'image': NS + '/images/6-3.webp', 'title': 'Envelopes', 'url': '/office/envelopes'}, {'image': NS + '/images/resized_image.png', 'title': 'Poly Mailer Envelopes', 'url': '/office/poly-mailer-envelopes'},
        {'image': NS + '/images/5-4.webp', 'title': 'Bubble Wrap', 'url': '/office/bubble-wraps'}]),
    B('feature_grid', title='Our Approach To Office Retail', intro='A practical, reliable way to source your everyday office and shipping essentials.', style='numbered', columns='4', tone='cream', items=[
        {'title': 'Stock', 'text': 'We carry the core supplies businesses rely on daily, from shipping materials to office basics, all items selected for durability and performance.'},
        {'title': 'Simplify', 'text': 'Find everything in one place. No multiple stops, no inconsistent quality — just straightforward access to the tools that keep your work moving.'},
        {'title': 'Support', 'text': 'Our team is available to help you choose the right materials for packing, mailing, storage, or office use — so you purchase with confidence.'},
        {'title': 'Supply', 'text': 'Whether you need a single item or ongoing restocks, we maintain consistent inventory to support businesses of all sizes.'}]),
    B('product_strip', title='Complete Office Retail Range', intro='Everything you need for packing, shipping, and everyday office operations — all in one place.', tabs='boxes,envelopes,tapes,bubble-wraps,tubes,paper-ream,poly-mailer-envelopes', limit=16, cta1_label='Shop Now', cta1_url='/office'),
    REVIEWS,
    B('faq', title='Frequently Asked Questions', intro=of_intro, items=of_faq),
])

# ---------------------------------------------------------------- PACK & SHIP (+ sub pages)
ps = body('pack-ship')
ps_intro, ps_faq = faq_of('pack-ship')
PROCESS = B('category_grid', title='The 1HomeOffice Pack & Ship Process', intro='Five ways we take the risk out of sending what matters.', items=[
    {'image': NS + '/images/5-2.webp', 'title': 'Art Packaging & Shipping', 'url': '/art-packaging-shipping'},
    {'image': NS + '/images/4-2.webp', 'title': 'Shipping Options', 'url': '/shipping-options'},
    {'image': NS + '/images/Untitled-design-4.webp', 'title': 'Dim Weight & Dim Pricing', 'url': '/dim-weight-dim-pricing'},
    {'image': NS + '/images/1-1.webp', 'title': 'Professional Packing Services', 'url': '/professional-packaging-services'},
    {'image': NS + '/images/3-1.webp', 'title': 'Packing Materials & Guidelines', 'url': '/packing-materials-guidelines'}])
PS_FAQ = B('faq', title='Frequently Asked Questions', intro='Here are some of the most common questions our customers ask about packing and shipping at 1HomeOffice.', items=ps_faq)
page('pack-ship', 'Pack & Ship', *meta('pack-ship'), [
    B('hero', style='full', eyebrow='Pack & Ship in Chelsea', title='Pack With Precision', title_accent='Ship With Confidence', text='Certified packing specialists, quality materials, and dependable carrier options come together to safeguard your items from start to finish.', media=NS + '/images/Pack-and-Ship-scaled.webp', cta1_label='Get a Quote', cta1_url='#quote', cta2_label='See How We Work', cta2_url='#process'),
    B('intro_split', title='Where Care, Quality, and Safety Meet', body='A dependable solution for anyone concerned about damage, packing errors, or choosing the wrong carrier. Each item is prepared with the materials, reinforcement, and stability carriers expect.\n\nOur Chelsea-based expertise ensures fragile, valuable, and uniquely shaped items travel safely with the right speed, cost, and carrier fit.', bullets=[{'text': 'Experienced & trained team'}, {'text': 'Secure packing methods'}, {'text': 'Affordable pricing'}, {'text': 'On-time delivery'}], images=[{'src': NS + '/images/Untitled-design-8-1.webp', 'alt': 'Packing at 1HomeOffice'}, {'src': NS + '/images/1-3.png', 'alt': 'Shipping carriers — DHL, USPS, UPS, FedEx'}], tone='white'),
    PACK_BADGES,
    dict(PROCESS, anchor='process'),
    B('feature_grid', title='A Better Way To Pack & Ship', intro='Thoughtful techniques and expert judgment that protect your items and simplify the process.', style='numbered', columns='4', tone='cream', items=[
        {'title': 'Protection for Fragile Items', 'text': 'High-value and delicate pieces receive the structure and cushioning they need.'},
        {'title': 'Clarity in Packing', 'text': 'Proper reinforcement, surfaces, corners, and fit handled by experienced packers.'},
        {'title': 'Smart Carrier Selection', 'text': 'Every shipment is paired with the carrier that best fits its route and requirements.'},
        {'title': 'Stress-free Delivery', 'text': 'Every shipment is prepared to carrier standards, reducing the chances of damage, delays, or claim issues.'}]),
    B('form', eyebrow='Shipping Estimator', title='Get a Shipping or Packing Quote', intro="Tell us what you're shipping, whether it's fragile, its approximate size (L × W × H) and weight. We'll reply with a personalized quote and carrier options.", form='shipping_quote'),
    B('cta_banner', eyebrow='Protect What Matters Most', title='From Fragile Pieces To High-Value Items, Get The Right Packing And Delivery Path Every Time.', image=NS + '/images/f067fc2c47b72c3f2fcba4174d423d9f27beafa3-1-1-scaled.webp', cta1_label='Inquire Now', cta1_url='#quote', cta2_label='Call (800) 860-6947', cta2_url=TEL),
    CARRIERS,
    REVIEWS,
    PS_FAQ,
])


def sub_pack(slug, form_key):
    t = body(slug)
    title, desc = meta(slug)
    h2 = re.search(r'^## (.*)$', t, re.M)
    before = [l.strip() for l in t[:h2.start()].split('\n') if l.strip() and not l.startswith('-')]
    eyebrow = before[-1] if before else ''
    head = h2.group(1).strip()
    # split camel-joined heading like "Optimized forSafety & Speed"
    m = re.match(r'(.*?[a-z.])([A-Z].*)', head)
    t1, t2 = (m.group(1), m.group(2)) if m else (head, '')
    after = t[h2.end():]
    hero_text = paras(after.split('\n###')[0].split('[')[0])
    hero_text = ' '.join(x for x in hero_text if 'Section' not in x)
    cta = re.search(r'\[([^\]]+)\]\((tel:[^)]+)\)', t)
    sec_title = re.search(r'^### (.*)$', after, re.M).group(1).strip()
    sec = section(t, sec_title)
    lines = [l for l in sec.split('\n') if l.strip()]
    accent = lines[0].strip() if lines and not lines[0].startswith('-') and len(lines[0]) < 40 else ''
    bul = [{'text': l.strip(' -').strip()} for l in lines if l.strip().startswith('-')]
    badge_words = ('Packing Materials', 'Load Transfer', 'Shipment Tracking', 'Carrier Options', 'Packing Standards')
    sec_body = '\n\n'.join(p for p in paras('\n'.join(l for l in sec.split('\n') if not l.strip().startswith('-'))) if p != accent and not any(w in p for w in badge_words))
    better = re.search(r'^### (A Better Way.*)$', t, re.M).group(1).strip()
    bsec = section(t, better, (1, 2, 3))
    bintro = paras(bsec.split('####')[0])
    cards = []
    for c in re.findall(r'#### (.*?)\n\n(.*?)(?=\n####|\Z)', bsec, re.S):
        cards.append({'title': c[0].strip(), 'text': ' '.join(paras(c[1]))})
    imgs = [u for u in images(slug) if 'trustindex' not in u and 'google' not in u and 'packing-material' not in u.lower() and 'load-transfer' not in u and 'tracking' not in u and 'carrier-options' not in u and 'packing-standard' not in u]
    bgs = re.findall(r'url\("(https[^"]+)"\)', raw(slug).split('## BGS')[1].split('## VIDS')[0])
    hero_img = fix_url(bgs[0]) if bgs else (imgs[0] if imgs else NS + '/images/Pack-and-Ship-scaled.webp')
    page(slug, sec_title, title, desc, [
        B('hero', style='full', eyebrow=eyebrow, title=t1.strip(), title_accent=t2.strip(), text=hero_text, media=hero_img, cta1_label=(cta.group(1).title() if cta else 'Get a Quote'), cta1_url='#quote', cta2_label='Call (800) 860-6947', cta2_url=TEL),
        B('intro_split', eyebrow=sec_title, title=accent and f'{sec_title} {accent}' or sec_title, body=sec_body, bullets=bul, images=[{'src': u, 'alt': sec_title} for u in imgs[:1]], tone='white'),
        PACK_BADGES,
        B('feature_grid', title=better, intro=' '.join(bintro), style='numbered', columns='4', tone='cream', items=cards),
        B('form', eyebrow='Free Quote', title='Get a Personalized Quote', intro="Share a few details and we'll reply with the best carrier, packing method and price.", form=form_key),
        dict(PROCESS),
        REVIEWS,
        PS_FAQ,
    ])


sub_pack('shipping-options', 'shipping_quote')
sub_pack('dim-weight-dim-pricing', 'shipping_quote')
sub_pack('professional-packaging-services', 'packing_quote')
sub_pack('packing-materials-guidelines', 'packing_quote')

# art logistics
art = body('art-packaging-shipping')
art_secs = []
for h, imgname in [('De-Install, Moving', 'Art-Logistics.png'), ('Local Transport and Shipping', 'NYC-Art-Logistics.png'), ('Premier Artwork Shipping', '5-1.webp'), ('Record of Custody', 'Estimates-for-Fine-Art-Shipping.jpg'), ('Soft Packing', 'Fine-Art-Packaging-and-Shipping'), ('Custom Crating', 'Fine-art-Shipping-Chelsea.jpg'), ('Considering Speed', '1-4.png')]:
    s = section(art, h)
    lines = s.split('\n')
    bullets = [{'text': l.strip('- ').strip()} for l in lines if l.strip().startswith('- ')]
    txt = '\n\n'.join(p for p in paras('\n'.join(l for l in lines if not l.strip().startswith('- '))))
    full_h = re.search(r'^### (' + re.escape(h) + r'.*)$', art, re.M).group(1)
    full_h = re.sub(r'([a-z,])([A-Z])', r'\1 \2', full_h)
    art_secs.append(B('intro_split', title=full_h, body=txt, bullets=bullets, images=[{'src': img('art-packaging-shipping', imgname), 'alt': full_h}], reverse=len(art_secs) % 2 == 1, tone='white' if len(art_secs) % 2 == 0 else 'cream'))
art_secs[2]['data'].update(cta1_label='Schedule Artwork Pickup', cta1_url='#quote')
quotes = re.findall(r'“\n\n(.*?)(?=\n\n“|\n\n!\[|\n\n###)', art, re.S)
page('art-packaging-shipping', 'Art Logistics', *meta('art-packaging-shipping'), [
    B('hero', style='full', eyebrow="New York's 1Home of", title='Art Logistics', text='1HomeOffice has been the “go to” resource for New York galleries, auction houses, art sellers and collectors for decades.', media=img('art-packaging-shipping', 'Fine-Art-Packaging-and-Shipping'), cta1_label='Get a Quote', cta1_url='#quote', cta2_label='Call (800) 860-6947', cta2_url=TEL),
    *art_secs,
    B('feature_grid', eyebrow="Don't take our word for it", title='People Are Talking About Us!', intro="Here's what our customers have to say on Yelp.", style='plain', columns='3', tone='white', items=[{'title': 'Yelp review', 'text': ' '.join(q.split()).strip('"')} for q in quotes]),
    B('form', eyebrow='Fill Out the Form to Get a Quote', title='Start With a Consultation', intro='There is no mystery to our services or pricing. Our art logistics services begin with a consultation. Without leaving the important business of running your gallery or your home, you can find out how much it will cost to pick up your treasure anywhere in New York City and safely transport it to our Chelsea millwork studio where a custom packing solution will be implemented. We usually initiate the consultation process with the completion of our website form but we can also obtain the necessary information in a phone call or screen share / video call.', form='packing_quote'),
    REVIEWS,
    PS_FAQ,
])

# ---------------------------------------------------------------- MAILBOXES
mb = body('mailboxes')
mb_intro, mb_faq = faq_of('mailboxes')
page('mailboxes', 'Mailboxes', *meta('mailboxes'), [
    B('hero', style='full', eyebrow='Your Authentic Chelsea Address', title='A Smarter Way', title_accent='to Manage Mail', text='Secure your authentic Chelsea business address and enjoy secure mail handling, package acceptance, and convenient access — all designed to simplify your day.', media=NS + '/images/1-1-home_11zon-1-1-2.webp', cta1_label='Reserve a Mailbox', cta1_url='#plans', cta2_label='Call for Mailbox Details', cta2_url=TEL),
    B('intro_split', eyebrow='Welcome to Your New Address', title='Never Miss a Delivery Again', body='With the rise of online shopping, millions of packages are reported lost, missed, or left unattended each year, especially in apartment buildings.\n\nAt 1HomeOffice, renting a mailbox gives you a secure, staffed address where mail and packages are received on your behalf and held until pickup, helping reduce lost or returned deliveries.\n\nYou can use the mailbox for personal or business needs, choose a clear plan, and complete setup online in just a few steps for more reliable mail handling.', images=[{'src': NS + '/images/1-1-home_11zon-1-4.webp', 'alt': 'Woman retrieving mail from secure mailbox wall'}], cta1_label='Explore Our Mailbox Options', cta1_url='#plans', tone='white'),
    MAIL_BADGES,
    B('intro_split', title='How a Mailbox Rental Works in Real Life', body='When you rent a mailbox at 1HomeOffice, your mail and packages are delivered to our staffed Chelsea location instead of your home address.\n\nIncoming items are received by our team, sorted by mailbox number, and stored securely on-site.\n\nYou are notified when mail or packages arrive, and everything is held until you pick it up during business hours or request forwarding.\n\nThis setup ensures deliveries are not missed, returned, or left unattended, while keeping your home address private.', images=[{'src': NS + '/images/1-1-home_11zon-1-1-2.webp', 'alt': 'Family opening a mailbox at 1HomeOffice'}], reverse=True, tone='cream'),
    dict(B('mailbox_plans', eyebrow='Mailbox Rentals', title='Our Pricing is Simple with No Hidden Fees', intro='Enjoy clear, straightforward plans designed to fit your needs. No surprises and no unexpected charges. What you see is what you pay.', kind='both', note='A one-time $25 setup fee applies for first-time individual customers. Government-issued ID is required to activate a mailbox.'), anchor='plans'),
    B('feature_grid', title='Why Is 1HomeOffice Mailbox Rentals Right For You?', intro='Enjoy secure, seamless mail management with transparent, flat-rate pricing and zero surprise charges.', style='icon', columns='4', tone='white', items=[
        {'title': 'Mail Handling', 'text': 'Secure mail handling with packages held safely until pickup.'},
        {'title': 'Professional Mailing Address', 'text': 'A real business-ready mailing address without using your home.'},
        {'title': 'Travel Frequently', 'text': 'Mail and packages are received even when you are away.'},
        {'title': '100% Privacy', 'text': 'You value privacy and convenience, with reliable access to mail.'}]),
    B('cta_banner', eyebrow='Mail Without Lost Packages', title='A Secure Mailbox Location In Chelsea, NY', text='Your deliveries are received, stored safely, and not left unattended or misplaced.', image=NS + '/images/1-1-home_11zon-1-4.webp', cta1_label='Reserve a Mailbox', cta1_url='#plans', cta2_label='Inquire Now', cta2_url=TEL),
    dict(REVIEWS, data={**REVIEWS['data'], 'title': 'Used by Thousands of Local Businesses and Individuals'}),
    B('faq', title='Frequently Asked Questions', intro='Here are some of the most common questions our customers ask about mailbox rentals at 1HomeOffice.', items=mb_faq),
])

COMPARE = B('comparison_table', title='Business vs Personal Mailbox', columns='Business Mailbox, Personal Mailbox', rows=[
    {'label': 'Real Street Address', 'cells': 'yes, yes'}, {'label': 'For Business Use', 'cells': 'yes, no'}, {'label': 'Privacy from Home Address', 'cells': 'yes, yes'},
    {'label': 'Package Acceptance (All Couriers)', 'cells': 'yes, yes'}, {'label': 'Signature Handling', 'cells': 'yes, yes'}, {'label': 'Mail & Parcel Forwarding', 'cells': 'yes, no'},
    {'label': 'Business Registration Support', 'cells': 'yes, no'}, {'label': 'Professional Presence', 'cells': 'yes, yes'},
    {'label': 'Ideal For', 'cells': 'LLCs; freelancers; e-commerce; consultants, Individuals; travelers; students; remote workers'}])
for kind in ['personal', 'business']:
    slug = f'{kind}-mailboxes'
    t = body(slug)
    _, fq = faq_of(slug) if 'Frequently Asked' in t else ('', mb_faq)
    if kind == 'personal':
        hero = B('hero', style='full', eyebrow='Secure | Private | Reliable', title='Your Chelsea', title_accent='Mailing Address', text='Enjoy a secure personal mailing address with dependable mail and package handling, flexible pickup options, and complete privacy — designed to keep your life organized and stress-free.', media=NS + '/images/personal-mailboxes-rjm8raki89fmcu662aqepcxfawz5ggo8ang6q2xi4u.webp', cta1_label='Rent a Mailbox', cta1_url='#plans', cta2_label='Call Us', cta2_url=TEL)
        welcome = B('intro_split', eyebrow='Welcome to Your Personal Address', title='A Real Street Address — Not a PO Box', body="Renting a personal mailbox here gives you a real street address you can use for all your mail and packages not a PO Box. We receive and sign for deliveries from all major couriers, keeping your items secure and organized. Your mail stays completely separate from your home address and is held safely until you're ready to pick it up.", images=[{'src': NS + '/images/personal-mailboxes-rjm8raki89fmcu662aqepcxfawz5ggo8ang6q2xi4u.webp', 'alt': 'Woman retrieving mail from secure mailbox wall'}], cta1_label='Rent a Mailbox', cta1_url='#plans', tone='white')
        why = B('feature_grid', title='Why This Mailbox?', intro='Flexible, secure, and perfect for life on the move.', style='icon', columns='3', tone='cream', items=[
            {'title': 'Your Mail, Always Safe', 'text': 'Avoid missing packages or dealing with apartment mail theft.'}, {'title': 'Mails Managed While Away', 'text': "Travel hassle free as your mail stays safe whenever you're away or busy."}, {'title': 'Clear Costs, No Surprises', 'text': 'One simple subscription plan. Auto-renews on your original date.'}])
        choose = B('intro_split', title='Why Individuals Choose Us', body='Where reliability meets professionalism.', bullets=[{'text': x} for x in ['A Chelsea address for mail and packages — not a PO box', 'We receive and sign for all major couriers', 'A refined solution that fits effortlessly into your lifestyle', 'Deliveries accepted seamlessly, no missed moments']], images=[{'src': NS + '/images/OBJECTS-1.jpg', 'alt': 'Receive and pick up your mail'}], tone='white')
        steps_text = ['Select a Business or Individual plan depending on your needs.', 'Your dedicated mailbox number + real NYC address becomes active instantly.', 'We sign, secure, notify, and hold all included.']
    else:
        hero = B('hero', style='full', eyebrow='Elevate Your Business Presence', title='Chelsea Address', title_accent='That Builds Trust', text='Secure a prestigious Chelsea business address with reliable mail handling, package acceptance, and flexible access — giving your company the credibility and convenience it deserves.', media=NS + '/images/business-mailboxes.webp', cta1_label='Rent a Mailbox', cta1_url='#plans', cta2_label='Call Us', cta2_url=TEL)
        welcome = B('intro_split', eyebrow='Welcome to Your Business Address', title='A Real Chelsea Street Address For Your Company', body='Renting a business mailbox gives your company a real Chelsea street address you can use for mail and packages from all major carriers.\n\nMail and packages are received at one location and kept ready for pickup during business hours. Using a business address rental helps keep your business mail separate from your home address and easier to manage.', images=[{'src': NS + '/images/business-mailboxes.webp', 'alt': 'Business mailbox wall'}], cta1_label='Rent a Mailbox', cta1_url='#plans', tone='white')
        why = B('feature_grid', title='Why This Mailbox?', intro='A practical way to manage business mail.', style='icon', columns='3', tone='cream', items=[
            {'title': 'Real Chelsea Street Address', 'text': 'Use a physical Chelsea street address for business mail and deliveries. This is not a PO Box for business.'}, {'title': 'Packages Accepted on Your Behalf', 'text': 'Mail and packages from USPS, UPS, FedEx, and DHL are received and held until pickup through our commercial mail boxes service.'}, {'title': 'Separate Address for Business Mail', 'text': 'Keep business mail organized using dedicated mailboxes for businesses instead of your personal address.'}])
        choose = B('intro_split', title='Why Businesses Choose Us', body='Built for businesses that need a simple way to manage mail.', bullets=[{'text': x} for x in ['Use a real Chelsea street address for mail and packages.', 'Have staff on-site to accept mail so nothing gets missed.', 'Keep business mail organized and separate from personal mail.', 'Choose flexible plans that match how long you actually need it.']], images=[{'src': NS + '/images/OBJECTS-1.jpg', 'alt': 'Receive and pick up your mail'}], tone='white')
        steps_text = ['Select a Business mailbox plan based on how you plan to use the business postal address service.', "After setup, you'll receive a dedicated mailbox number and a real Chelsea street address for mail and packages.", 'Mail and packages are accepted on your behalf and held until you pick them up during business hours. Notifications are provided when items arrive.']
    page(slug, f'{kind.title()} Mailboxes', *meta(slug), [
        hero, welcome, MAIL_BADGES, why,
        dict(B('mailbox_plans', title=f'{kind.title()} Mailboxes', intro='Enjoy clear, straightforward plans designed to fit your needs. Pay only your selected plan rate, with no surprises or unexpected charges. What you see is what you pay.', kind=kind, note=('A one-time $25 setup fee applies for first-time individual customers. ' if kind == 'personal' else '') + 'Government-issued ID is required to activate a mailbox. Plans auto-renew on your original start date — you can switch auto-renew off any time in your account.'), anchor='plans'),
        B('steps', title='How It Works', intro='Your mailbox, ready in minutes.', items=[
            {'title': 'Choose Your Mailbox', 'text': steps_text[0], 'image': NS + '/images/Group-1000006015-1.jpg'},
            {'title': 'Get Your Chelsea Street Address', 'text': steps_text[1], 'image': NS + '/images/Group-1.jpg'},
            {'title': 'Receive & Pick Up Your Mail', 'text': steps_text[2], 'image': NS + '/images/OBJECTS-1.jpg'}]),
        choose, COMPARE, REVIEWS,
        B('faq', title='Frequently Asked Questions', intro='Common questions about mailbox rentals at 1HomeOffice.', items=fq),
    ])

# ---------------------------------------------------------------- INSPIRED SPACES
ins = body('inspired')
in_intro, in_faq = faq_of('inspired')
page('inspired', 'Inspired Spaces', *meta('inspired'), [
    B('hero_slider', autoplay_seconds=6, slides=[{'title': t, 'title_accent': a, 'text': x, 'media': DEV + f'/inspired-space-slider-{n}.webp', 'cta1_label': c1, 'cta1_url': u1, 'cta2_label': '3D Tour', 'cta2_url': TOUR} for n, t, a, x, c1, u1 in [
        (1, 'Inspired', 'Spaces', 'Coworking, meeting rooms and event courtyards in the heart of Chelsea — designed for focus, creativity and success.', 'Book a Day Pass', '/plans/daypass'),
        (2, 'Corporate,', 'Redefined', 'Designed for dialogue, decisions, and presence.', 'Book a Meeting Room', '/plans/meetingpass'),
        (3, 'For', 'Focus', 'Quiet, private settings for uninterrupted work.', 'Book an Alcove', '/plans/daypass'),
        (4, 'Work,', 'Elevated', 'A calm, refined setting for productivity, flexibility, and flow.', 'See Workstations', '/room/workstation'),
        (5, 'Open. Refined.', 'Versatile.', 'From wellness sessions to celebrations and private events, our Courtyards offer an open, refined setting.', 'Inquire About Events', '/inquire?type=event'),
        (6, 'Life', 'Optimized', 'Escape noisy cafés — step into calm, light-filled rooms built for deep work.', 'Book a Tour', '/inquire'),
        (7, 'Be Calm.', 'Be Focused.', 'Natural light, quiet separation from street noise and handcrafted furnishings.', 'Book a Day Pass', '/plans/daypass'),
        (8, 'Between', 'the Moments', 'A place to meet, plan, or work — available when you need it.', 'Inquire Now', '/inquire')]]),
    B('intro_split', eyebrow='Event Courtyards', title='Open. Refined. Versatile.', body='From wellness sessions to celebrations and private events, our Courtyards offer an open, refined setting where every experience feels intentional and elevated.', images=[{'src': DEV + '/inspired-space-refined-1.webp', 'alt': 'Outdoor Courtyard 1'}, {'src': DEV + '/inspired-space-refined-2.webp', 'alt': 'Outdoor Courtyard 2'}], cta1_label='Reserve Inner Courtyard', cta1_url='/inquire?type=event&space=innercourtyard', cta2_label='Reserve Long Courtyard', cta2_url='/inquire?type=event&space=longcourtyard', tone='white'),
    B('feature_grid', title='Choose How You Work Today', style='image', columns='3', tone='cream', items=[
        {'image': DEV + '/trio-card-1.avif', 'title': 'Meeting', 'text': 'Private rooms for conversations that matter — from client meetings to workshops.', 'link_label': 'Meeting Passes', 'link_url': '/plans/meetingpass'},
        {'image': DEV + '/trio-card-2.avif', 'title': 'Day Pass', 'text': 'Workstations and private alcoves for a focused day away from home.', 'link_label': 'Day Passes', 'link_url': '/plans/daypass'},
        {'image': DEV + '/trio-card-3.webp', 'title': 'Events', 'text': 'Indoor-outdoor courtyards for curated gatherings, workshops and celebrations.', 'link_label': 'Inquire', 'link_url': '/inquire?type=event'}]),
    B('tour', eyebrow='Life Optimized', title='Walk Through The Space In 3D', text='Explore every room, alcove and courtyard before you visit.', url=TOUR + '&play=1'),
    B('spaces_showcase', eyebrow='Corporate, Redefined', title='Meeting Rooms', intro='Designed for Dialogue, Decisions, and Presence.', types='meeting', cta1_label='Meeting Passes', cta1_url='/plans/meetingpass'),
    B('spaces_showcase', eyebrow='For Focus', title='Private Alcoves', intro='Quiet, private settings for uninterrupted work.', types='alcove', cta1_label='Day Passes', cta1_url='/plans/daypass'),
    B('intro_split', eyebrow='Work, Elevated', title='Workstations', body='A calm, refined setting for productivity, flexibility, and flow. Designed for focus and efficiency, each station provides a quiet, organized space to tackle tasks, hold quick collaborations, or make progress uninterrupted.', images=[{'src': 'https://1homeoffice.com/core/media/media.nl?id=434105&c=6389585&h=ELenqR6lhA9LkLx4jskaDqVtB74kkDxT8pWnS3ozC0kpDoQ4', 'alt': 'Workstations'}], cta1_label='Learn More', cta1_url='/room/workstation', reverse=True, tone='white'),
    B('cta_banner', eyebrow='Events', title='Between the Moments', text='As the city gathers for the World Cup, find a place to meet, plan, or work, available when you need it.', image=DEV + '/inspired-space-event-1.avif', cta1_label='Inquire Now', cta1_url='/inquire?type=event'),
    B('resources', eyebrow='Resources', title='Thoughtfully Equipped', intro='Everything is set up to feel intentional, calm & ready when you arrive.', footnote='Some resources are provided at a nominal charge & require prior arrangement.'),
    dict(REVIEWS, data={**REVIEWS['data'], 'title': 'What Our Customers Are Saying'}),
    B('faq', title='Frequently Asked Questions', intro=in_intro, items=in_faq),
])

# ---------------------------------------------------------------- PASSES
def info_cols():
    return B('info_columns', title='Good To Know', items=[
        {'title': 'Hours', 'body': '{{hours}}'},
        {'title': 'Cancellation Policy', 'body': 'Bookings may be cancelled or changed up to **48 hours** before the start time for a full credit. Inside 48 hours bookings are non-refundable. Multi-day packs are non-refundable, but an untouched pack can be transferred. [Read the Spaces Policy](/spaces-policy)'},
        {'title': 'General Information', 'body': '- Complimentary beverages — coffee, tea, and sparkling water.\n- Access requires a confirmed booking; walk-ins can’t be guaranteed.\n- Bookings are confirmed within 24 hours.'},
        {'title': 'Directions', 'body': '1HomeOffice Inspired Space is located at **245 8th Avenue, New York, NY 10011**. [Get directions](https://maps.google.com?saddr=Current+Location&daddr=40.744928,-73.999054)'}])


dp_intro, dp_faq = faq_of('plans_daypass')
page('plans/daypass', 'Day Pass', *meta('plans_daypass'), [
    B('hero', style='split', eyebrow='Day Pass', title='Refined, On-Demand', title_accent='Workspace Access', text='1HomeOffice Day Passes offer refined, on-demand access to luxury workspaces — from focused desks to private alcoves and curated meeting rooms. Flexible. Discreet. Designed for how you work.', media=DEV + '/Daypass-1.jpg', cta1_label='Choose a Pass', cta1_url='#passes', cta2_label='Talk to Us', cta2_url='/inquire'),
    dict(B('pass_cards', title='Pick Your Pass', intro='Every day is an 8-hour pass within opening hours. Packs never expire — book days whenever you need them.', categories='workstation,alcove', note='Full Day Passes cover the full 12-hour operating day (8:00 AM – 8:00 PM).'), anchor='passes'),
    B('resources', eyebrow='Resources', title='Included With Your Pass', intro='Some resources are provided at a nominal charge & require prior arrangement.'),
    B('steps', eyebrow='How it Works', title='Effortless From Start To Finish', intro='Getting access to 1HomeOffice is intentionally simple — designed to respect your time and your way of working.', image=DEV + '/Pass-page-Howitworks.png', items=[
        {'title': 'Choose Your Pass Category', 'text': 'Select the setup that suits your workflow — a focused Workstation or a more private Alcove for deeper concentration.', 'image': DEV + '/Category-icon.png'},
        {'title': 'Pick Your Pass Package', 'text': 'Choose a package based on how many days you need. Flexible options with no memberships or long-term commitments.', 'image': DEV + '/Pass-icon.png'},
        {'title': 'Secure Your Access', 'text': 'Add your selected pass to cart and complete checkout through our secure payment system. Simple, fast, and fully online.', 'image': DEV + '/Access-icon.png'},
        {'title': 'Check Availability', 'text': 'Instantly view available spaces for your preferred date and time through our booking portal. Select your ideal slot with real-time availability.', 'image': DEV + '/Availability-icon.png'},
        {'title': 'Reserve Your Space', 'text': 'Confirm your booking. Your space will be prepared and ready — so you can step in and start working without delay.', 'image': DEV + '/Reserve-icon.png'}], cta1_label='Book Now', cta1_url='#passes', cta2_label='Contact Us', cta2_url='/inquire'),
    info_cols(),
    B('spaces_showcase', title='Find Your Perfect Space', intro='From Meeting Rooms To Alcoves And Private Workstations, Discover The Right Setting For Your Next Work Session', types='alcove,workstation,meeting'),
    REVIEWS,
    B('faq', title='Frequently Asked Questions', intro=dp_intro, items=dp_faq),
])
mp_intro, mp_faq = faq_of('plans_meetingpass')
page('plans/meetingpass', 'Meeting Pass', *meta('plans_meetingpass'), [
    B('hero', style='split', eyebrow='Meeting Pass', title='Meeting Rooms For', title_accent='Conversations That Matter', text='Private, thoughtfully designed meeting rooms for conversations that matter — from client meetings to workshops and working sessions.', media=DEV + '/Meetingpass-1.webp', cta1_label='See Meeting Options', cta1_url='#passes', cta2_label='3D Tour', cta2_url=TOUR),
    dict(B('pass_cards', title='Meeting Options', intro='Book a private meeting room for exactly the time you need — a few focused hours or a full working day. Inspired Space Meeting Rooms are made for presentations, interviews, workshops, and team sessions, with a professional setup and a calm, elevated atmosphere. Choose the pack that fits your schedule and pay only for the hours you’ll use. No memberships. No long-term commitments.', categories='meeting', note='Integrated AV and complimentary beverages are included. Standard hourly bookings have a two-hour minimum.'), anchor='passes'),
    B('resources', eyebrow='Resources', title='Every Room, Ready', intro='Some resources are provided at a nominal charge & require prior arrangement.'),
    B('steps', eyebrow='How it Works', title='Effortless From Start To Finish', intro='Getting access to 1HomeOffice is intentionally simple — designed to respect your time and your way of working.', image=DEV + '/Meetingpass-2.webp', items=[
        {'title': 'Select Your Meeting Pass Package', 'text': 'Choose a package based on how many hours you need. Flexible options with no memberships or long-term commitments.', 'image': DEV + '/Pass-icon.png'},
        {'title': 'Secure Your Access', 'text': 'Add your selected pass to cart and complete checkout through our secure payment system. Simple, fast, and fully online.', 'image': DEV + '/Access-icon.png'},
        {'title': 'Check Availability', 'text': 'Instantly view available spaces for your preferred date and time through our booking portal. Select your ideal slot with real-time availability.', 'image': DEV + '/Availability-icon.png'},
        {'title': 'Reserve Your Space', 'text': 'Confirm your booking. Your meeting room will be fully set up and ready — so your team can walk in and get started.', 'image': DEV + '/Reserve-icon.png'}], cta1_label='Book Now', cta1_url='#passes', cta2_label='Contact Us', cta2_url='/inquire'),
    info_cols(),
    B('spaces_showcase', title='Find Your Perfect Space', intro='From Meeting Rooms To Alcoves And Private Workstations, Discover The Right Setting For Your Next Work Session', types='meeting,alcove,workstation'),
    REVIEWS,
    B('faq', title='Frequently Asked Questions', intro=mp_intro, items=mp_faq),
])

# ---------------------------------------------------------------- ABOUT
ab = body('about-us')
about_p = paras(section(ab, 'About Us', (1, 2, 3)))
page('about-us', 'About Us', *meta('about-us'), [
    B('hero', style='split', eyebrow='Who We Are', title='Rooted in Chelsea.', title_accent="Built for the way you work today.", text=about_p[2] if len(about_p) > 2 else '', media=NS + '/images/About%20us%20images/1256.jpg', cta1_label='Our Services', cta1_url='#services', cta2_label='Plan a Visit', cta2_url='/contact-us'),
    B('intro_split', title='A Full Service Solutions Center in Chelsea', body='\n\n'.join(about_p[3:7]), images=[{'src': NS + '/images/About%20us%20images/1256.jpg', 'alt': '1HomeOffice Today'}, {'src': NS + '/images/About%20us%20images/media.nl_-3.jpeg', 'alt': 'Chelsea in the 1900s'}], tone='white'),
    B('cta_banner', eyebrow='Planning a visit?', title="You’ll find 1HomeOffice at 245 8th Avenue in Chelsea, New York.", text=about_p[7] if len(about_p) > 7 else '', image=NS + '/images/About%20us%20images/2-about-us-1.webp', cta1_label='Get Directions', cta1_url='https://maps.google.com?saddr=Current+Location&daddr=40.744928,-73.999054', cta2_label='Contact Us', cta2_url='/contact-us'),
    B('feature_grid', title='Our Approach to Excellence', intro='A commitment to delivering dependable, professional support every day.', style='numbered', columns='4', tone='cream', items=[
        {'title': 'Community Driven', 'text': 'Rooted in Chelsea. Built on relationships.'}, {'title': 'Efficiency Without Compromise', 'text': 'Speed and reliability without sacrificing quality.'},
        {'title': 'Professional Standards', 'text': 'Structured systems, experienced staff, consistent results.'}, {'title': 'Service with Accountability', 'text': 'When we take on a task, it gets done right.'}]),
    B('gallery', title='1HomeOffice at a Glance', images=[{'src': NS + '/images/About%20us%20images/2-about-us-1.webp', 'caption': '1HomeOffice at a Glance'}]),
    dict(B('feature_grid', title='Everything You Need. In One Place.', style='image', columns='4', tone='white', items=[
        {'image': I + '/Copy_01.jpg', 'title': 'Copy', 'text': 'High-quality copying and document production for businesses, students, and professionals. From single-page copies to large-volume projects, we ensure accuracy, speed, and clean presentation.', 'link_label': 'Learn More', 'link_url': '/copy'},
        {'image': NS + '/images/personal-mailboxes-1.webp', 'title': 'Design', 'text': 'Professional design services that bring your ideas to life. From branding and marketing materials to print-ready layouts, we help you present your business with clarity and confidence.', 'link_label': 'Learn More', 'link_url': '/design'},
        {'image': NS + '/images/poster.webp', 'title': 'Printed Posters', 'text': 'Through our partnership with Visual Magic, we facilitate high-quality poster printing for personal and artist photography, combined with professional packing, secure handling, and reliable delivery.', 'link_label': 'Learn More', 'link_url': '/printed-poster'},
        {'image': NS + '/images/Pack-and-Ship-scaled.webp', 'title': 'Pack & Ship', 'text': 'Secure packing and reliable delivery through FedEx, USPS, UPS, and DHL. From critical documents to fragile artwork and high-value items, every shipment is handled with precision and care.', 'link_label': 'Learn More', 'link_url': '/pack-ship'},
        {'image': NS + '/images/1-1-home_11zon-1-4.webp', 'title': 'Mailboxes', 'text': 'Private mailboxes with secure handling and mail forwarding for individuals and businesses of all sizes. A trusted Chelsea address backed by dependable support.', 'link_label': 'Learn More', 'link_url': '/mailboxes'},
        {'image': NS + '/images/Office-retail-1.webp', 'title': 'Office Retail', 'text': 'Essential office supplies, packing materials, and everyday business necessities available online and in store for convenience and efficiency.', 'link_label': 'Learn More', 'link_url': '/office-retail'},
        {'image': SCA + '/Homepage-Slider-img-7.webp', 'title': 'Inspired Spaces', 'text': 'Professional workspaces, meeting rooms, and event spaces in NYC designed for productivity, collaboration, and flexibility.', 'link_label': 'Learn More', 'link_url': '/inspired'}]), anchor='services'),
    REVIEWS,
])

# ---------------------------------------------------------------- CONTACT / INQUIRE / PORTFOLIO
page('contact-us', 'Contact Us', *meta('contact-us'), [
    B('hero', style='compact', eyebrow='We’re Here To Help', title='Contact Us', text='Call, email or drop by 245 8th Avenue. For space bookings and events, use the inquiry form and we’ll reply within one business day.', cta1_label='(800) 860-6947', cta1_url=TEL, cta2_label='info@1homeoffice.com', cta2_url='mailto:info@1homeoffice.com'),
    B('contact_block', title='Visit Us in Chelsea', text='245 8th Avenue, New York, NY 10011 — between 22nd and 23rd Streets.', show_map=True),
    B('form', title='Send Us a Message', intro='Questions about printing, shipping, mailboxes or anything else — we read every message.', form='contact'),
])
page('inquire', 'Inquire', *meta('inquire'), [
    B('hero', style='compact', eyebrow='General Inquiry', title='Inquire About Spaces & Events', text='Please take a moment to fill out this form so we can assist you efficiently. Final confirmation is provided within 24 hours.'),
    B('form', title='Tell Us What You Need', form='space_inquiry'),
    B('info_columns', title='Good To Know', items=[
        {'title': 'Event Spaces', 'body': 'The Inner Courtyard and Long Courtyard are priced on inquiry. Food and beverage are quoted separately. A deposit (full F&B plus 20% of the rest) secures your date; the balance is due 72 hours before the event.'},
        {'title': 'Workstations & Alcoves', 'body': 'Booked with Day Passes. [See Day Passes](/plans/daypass)'},
        {'title': 'Meeting Rooms', 'body': 'Booked hourly or with Meeting Passes. [See Meeting Passes](/plans/meetingpass)'}]),
])
page('portfolio', 'Portfolio', *meta('portfolio'), [
    B('hero', style='split', eyebrow='Print That Moves People', title='Rush Pop-Up Posters', title_accent='Custom posters, printed fast and fitted to your space', text='The Hair Generation walked in at 8 a.m. needing posters for a pop-up at Fellini Cafe later that week — printed in one day to fit frames that couldn’t be opened.', media=fix_url('https://6389585.app.netsuite.com/c.6389585/images/Rush Pop-Up Posters.jpg'), cta1_label='Read The Story', cta1_url='/portfolio/rush-pop-up-posters', cta2_label='Shop Now', cta2_url='/printed-poster'),
    B('projects_grid', eyebrow='Featured Projects', title="A Look At What We've Done For Neighbours And Local Businesses", limit=12),
    B('cta_banner', title='From One Print To A Full Event, We Make It Happen', text='Tell us what you need — we’ll find the fastest way to get it done.', image=fix_url('https://6389585.app.netsuite.com/c.6389585/images/Portfolio.webp'), cta1_label='Start a Project', cta1_url='/design', cta2_label='Call Us', cta2_url=TEL),
    REVIEWS,
])

# ---------------------------------------------------------------- POLICIES
for slug in ['spaces-policy', 'privacy-policy', 'shipping-policy', 'return-policy']:
    t = body(slug)
    t = re.sub(r'^- \[Home\].*?\n(- .*\n)*', '', t, flags=re.M)
    lines = t.split('\n')
    start = next(i for i, l in enumerate(lines) if l.startswith('## '))
    title_line = lines[start][3:].strip()
    txt = '\n'.join(lines[start + 1:])
    txt = re.sub(r'^\s*Spaces Policy \| 1HomeOffice\s*$', '', txt, flags=re.M)
    # tables flattened by the crawler: "a | b | c |" → markdown table rows
    out = []
    for l in txt.split('\n'):
        if l.count(' | ') >= 1 and l.rstrip().endswith('|'):
            cells = [c.strip() for c in l.rstrip(' |').split(' | ')]
            out.append('| ' + ' | '.join(cells) + ' |')
        else:
            out.append(l)
    txt = '\n'.join(out)
    # add header separators to table runs
    res, prev_table = [], False
    for l in [x for x in txt.split('\n')]:
        is_t = l.startswith('| ')
        if is_t and not prev_table:
            res.append(l); res.append('| ' + ' | '.join(['---'] * (l.count('|') - 1)) + ' |')
        elif is_t or l.strip():
            res.append(l)
        else:
            if not prev_table: res.append(l)
            else: continue
        prev_table = is_t if (is_t or l.strip()) else prev_table
    txt = clean_md('\n'.join(res))
    txt = re.sub(r'(\|)\n(?!\|)', r'\1\n\n', txt)
    page(slug, title_line.split('|')[0].strip() or slug, *meta(slug), [
        B('hero', style='compact', eyebrow='1HomeOffice', title=title_line.split('|')[0].strip()),
        B('rich_text', body=txt, narrow=True),
    ])

json.dump(pages, open(os.path.join(OUT, 'pages.json'), 'w'), indent=1, ensure_ascii=False)

# ---------------------------------------------------------------- PROJECTS
pf = body('portfolio')
PF_ALL = images('portfolio')
def pf_imgs(folder, n, extra=None):
    out = [u for u in PF_ALL if folder in u][:n]
    return ([extra] if extra else []) + [u for u in out if u != extra]
projects = [
    {'slug': 'rush-pop-up-posters', 'title': 'Rush Pop-Up Posters', 'client': 'The Hair Generation', 'category': 'Posters', 'summary': 'Posters made to fit the frames — printed in one day for a pop-up at Fellini Cafe.',
     'body': section(pf, 'Posters Made To Fit The Frames') + '\n\n#### The Challenge\n\n' + section(pf, 'The Challenge') + '\n\n#### The Solution\n\n' + section(pf, 'The Solution') + '\n\n#### The Result\n\n' + section(pf, 'The Result'), 'images': pf_imgs('Popup%20Hairline', 5)},
    {'slug': 'de-nada-tequila-paper-map', 'title': 'De Nada Tequila - Paper Map', 'client': 'De Nada Tequila', 'category': 'Print', 'summary': 'Three hours to a better impression — 20 precision-folded pocket maps.', 'body': section(pf, 'Three Hours To A Better Impression'), 'images': pf_imgs('De%20Nada', 6)},
    {'slug': 'handball-double-tournament', 'title': 'Handball Double Tournament', 'client': 'Nick', 'category': 'Prints', 'summary': 'Behind every print is a story — gallery-grade 11×14 prints, ready to frame.', 'body': section(pf, 'Behind Every Print Is A Story'), 'images': pf_imgs('HandBall', 3)},
    {'slug': 'zaar-line-cafe-storefront-posters', 'title': 'ZAAR Line Cafe Storefront Posters', 'client': 'ZAAR Line Cafe', 'category': 'Large Format', 'summary': 'Big prints for a bold storefront — 82" × 40" door and 70" × 81" window panels.', 'body': section(pf, 'Big Prints For A Bold Storefront'), 'images': pf_imgs('ZAARLINE', 5)},
]
for p in projects:
    p['body'] = clean_md(re.sub(r'^-\s*$', '', p['body'], flags=re.M))
json.dump(projects, open(os.path.join(OUT, 'projects.json'), 'w'), indent=1, ensure_ascii=False)

# ---------------------------------------------------------------- SPACES
SPACE_DEF = [
    ('innercourtyard', 'event', 25, 25, 0), ('longcourtyard', 'event', 25, 25, 0),
    ('courtyard', 'meeting', 8, 8, 7), ('trenza', 'meeting', 10, 10, 9), ('carrara', 'meeting', 10, 10, 9), ('boston', 'meeting', 6, 6, 5),
    ('foyer', 'alcove', 2, 2, 1), ('palladio', 'alcove', 2, 2, 1), ('pietra', 'alcove', 2, 2, 1), ('serpentine', 'alcove', 2, 2, 1), ('travertine', 'alcove', 2, 2, 1),
    ('workstation', 'workstation', 1, 1, 0),
]
spaces = []
for i, (slug, typ, cap, _, guests) in enumerate(SPACE_DEF):
    t = body('room_' + slug)
    title, desc = meta('room_' + slug)
    name = re.search(r'^## (.*)$', t, re.M).group(1).strip()
    label = re.search(r'^(Upto .*|\d+ Person Desk)$', t, re.M).group(1).replace('Upto', 'Up to')
    d = t.split('Copy link')[1].split('### Resources')[0]
    d = d.split('\n', 1)[1] if '\n' in d else d
    dps = paras(d)
    seen = []
    for p in dps:
        if p not in seen:
            seen.append(p)
    desc_md = clean_md('\n\n'.join(seen))
    imgs = [u for u in images('room_' + slug) if 'media.nl' in u]
    spaces.append({'slug': slug, 'name': name.replace('The ', '') if typ == 'meeting' else name, 'type': typ, 'capacity_label': label if typ != 'event' else 'Up to 25 guests', 'capacity': cap,
                   'seats': 8 if typ == 'workstation' else 1, 'guests_allowed': guests, 'short_description': seen[0][:300] if seen else '', 'description': desc_md, 'images': imgs,
                   'hourly_rate': 85 if typ == 'meeting' else None, 'is_bookable': typ != 'event', 'requires_approval': True, 'min_hours': 2 if typ == 'meeting' else 8,
                   'tour_url': TOUR, 'meta_title': title, 'meta_description': desc, 'sort_order': i})
json.dump(spaces, open(os.path.join(OUT, 'spaces.json'), 'w'), indent=1, ensure_ascii=False)

# ---------------------------------------------------------------- REVIEWS
rv = json.load(open(os.path.join(CRAWL, 'reviews.json')))['revs']
mp = body('plans_meetingpass')
reviews = []
for n, r in enumerate(rv):
    m = re.search(re.escape(r['name']) + r'\n\n([A-Z][a-z]+ \d{1,2}, \d{4})', mp)
    date = None
    if m:
        from datetime import datetime
        date = datetime.strptime(m.group(1), '%B %d, %Y').strftime('%Y-%m-%d')
    topic = 'mailbox' if 'mail' in r['text'].lower() else 'spaces' if 'meeting' in r['text'].lower() else 'shipping' if 'ship' in r['text'].lower() else 'general'
    reviews.append({'author': r['name'], 'rating': r['stars'] or 5, 'text': r['text'].strip(), 'source': 'Google', 'review_date': date, 'topic': topic, 'sort_order': n})
json.dump(reviews, open(os.path.join(OUT, 'reviews.json'), 'w'), indent=1, ensure_ascii=False)

# ---------------------------------------------------------------- PRODUCTS
compact = {x['id']: x for x in json.load(open(os.path.join(CRAWL, 'items_compact.json')))}
texts = {x['id']: x for x in json.load(open(os.path.join(CRAWL, 'items_text.json')))['items']}


def category_for(sku, name):
    if sku.startswith('PKMT-BOX'): return 'boxes'
    if sku.startswith('PKMT-TAPE'): return 'tapes'
    if sku.startswith('PKMT-BBLW'): return 'bubble-wraps'
    if sku.startswith('PKMT-TUBE'): return 'tubes'
    if sku.startswith('PKMT-ENVL-POLY'): return 'poly-mailer-envelopes'
    if sku.startswith('PKMT-ENVL'): return 'envelopes'
    if sku.startswith('CPPR-PAPR'): return 'paper-ream'
    if 'CRD' in sku or sku.startswith('Art Print'): return 'prints'
    return None


def tidy(t):
    if not t:
        return ''
    t = re.sub(r'^#+\s*(Key Features|Details|Specifications|How It Works|Frequently Asked Questions)\s*:?\s*$', '', t, flags=re.M | re.I)
    return clean_md(t)


products = []
used_slugs = set()
for iid, c in compact.items():
    sku, name = c['sku'], c['n']
    if sku.startswith('WKSP-') or name in ('Business Mailbox', 'Personal Mailbox'):
        continue
    tx = texts.get(iid, {})
    cat = category_for(sku, name)
    if name == 'Copy':
        typ, cat = 'copy', None
    elif name == 'Copy Service Fee':
        typ = 'service'
    elif cat == 'prints':
        typ = 'print'
    else:
        typ = 'retail'
    slug = c['u']
    if slug in used_slugs:
        slug = slug + '-' + str(iid)
    if typ == 'copy':
        slug, name = 'copy-service', 'Copy & Print'
    used_slugs.add(slug)
    meta_t = re.search(r'name="title" content="([^"]*)"', tx.get('metataghtml', '') or '')
    meta_d = re.search(r'name="description" content="([^"]*)"', tx.get('metataghtml', '') or '')
    products.append({
        'legacy_id': str(iid), 'sku': sku, 'slug': slug, 'name': name.replace('  ', ' ').strip(), 'category': cat, 'type': typ, 'price': c['p'],
        'short_description': tidy(tx.get('storedescription', '')), 'description': tidy(tx.get('storedetaileddescription', '') or tx.get('featureddescription', '')),
        'details': tidy(tx.get('item_details', '')), 'specs': tidy(tx.get('pdp_specs', '')), 'key_features': tidy(tx.get('key_features', '')),
        'how_it_works': tidy(tx.get('pdp_how_it_works', '')), 'faq': faq(re.split(r'\n\s*\n', tidy(tx.get('pdp_faq', '')), maxsplit=1)[-1]) if tx.get('pdp_faq') else [],
        'images': [x.replace('I/', I + '/') for x in c.get('img', [])], 'stock_qty': c.get('qty'), 'pickup_available': bool(c.get('pickup')),
        'requires_upload': (c.get('upload') in ('Photo', 'Document')) or typ == 'copy', 'status': 'hidden' if typ == 'service' else 'active',
        'meta_title': meta_t.group(1) if meta_t else name, 'meta_description': meta_d.group(1) if meta_d else '',
        'taxable': True,
    })


def print_pdp(mdname):
    t = open(os.path.join(CRAWL, 'md', mdname + '.md'), encoding='utf-8').read().split('## IMAGES')[0]
    out = {}
    out['details'] = ' '.join(paras(section(t, 'Details')))
    out['specs'] = ' '.join(paras(section(t, 'Specifications')))
    third = re.search(r'^### (?!Details|Specifications|Upload|Why|Trusted|Frequently)(.*)$', t.split('### Specifications',1)[1], re.M).group(1).strip()
    sec3 = section(t, third, (1, 2, 3))
    sec3 = re.sub(r'#### (Perfect For:|Delivery Options:)\s*', r'**\1**\n\n', sec3)
    out['description'] = '#### ' + third + '\n\n' + clean_md(re.sub(r'#### (Perfect For:|Delivery Options:)', r'**\1**', sec3))
    why = re.search(r'^### (Why Our.*)$', t, re.M).group(1)
    wsec = section(t, why, (1, 2, 3))
    feats = re.findall(r'#### (.*?)\n\n(.*?)(?=\n\n!\[|\n####|\Z)', wsec, re.S)
    out['key_features'] = '\n'.join(f'- **{a.strip()}** — {" ".join(b.split())}' for a, b in feats)
    fsec = t.split('### Frequently Asked Questions', 1)[1]
    out['faq'] = faq(fsec)
    return out


matte = print_pdp('5x7-Matte-Print')
single = print_pdp('pdp_5x7-Single-Postcard-25-Pack')
folded = print_pdp('pdp_5x7-Folded-Postcard-25-Pack')
DESIGNS = ['Bryant Park', 'Dumbo', 'Empire State Building', 'Hotel Chelsea', 'Rockefeller Center', 'The High Line']
for pr in products:
    if pr['type'] != 'print':
        continue
    src = matte if 'Matte' in pr['name'] else folded if 'Folded' in pr['name'] else single
    pr.update({k: v for k, v in src.items()})
    m = re.search(r'\((\d+) Pack\)', pr['name'])
    if m:
        n = int(m.group(1)); kind = 'folded postcards' if 'Folded' in pr['name'] else 'postcards'
        each = pr['price'] / n
        pr['key_features'] = re.sub(r'\$\d+ for 25 [a-z ]*postcards\. That’s \$[\d.]+ a card', f'${pr["price"]:g} for {n} {kind}. That’s ${each:.2f} a card', pr['key_features'])
    if 'Matte' in pr['name']:
        pr['requires_upload'] = False
        pr['options'] = [{'name': 'Design', 'required': True, 'values': [{'label': d, 'image': NS + '/images/Photo-Catalog/' + d.replace(' ', '-') + '.png'} for d in DESIGNS]}]
    else:
        pr['requires_upload'] = True
        pr['upload_hint'] = 'JPG or PNG · Max size: 9MB'
for pr in products:
    pr['images'] = [fix_url(u) for u in pr['images']]
products.sort(key=lambda p: (p['category'] or 'zz', p['price']))
json.dump(products, open(os.path.join(OUT, 'products.json'), 'w'), indent=1, ensure_ascii=False)

print('pages', len(pages), 'projects', len(projects), 'spaces', len(spaces), 'reviews', len(reviews), 'products', len(products))

# ---------------------------------------------------------------- POLICY ALIGNMENT
# The live site contradicts its own Spaces Policy in three FAQ answers. The booking engine
# enforces the Spaces Policy, so these answers are aligned to it and every change is logged.
ALIGN = {
    'What are the operating hours for 1HomeOffice Spaces?': '**Space Booking Hours:**\n\n- **Weekdays (Mon–Fri):** 8:00 AM – 8:00 PM\n- **Event Spaces:** bookable at any time, subject to availability and the event rules in our [Spaces Policy](/spaces-policy).\n\nNeed some flexibility? Access outside these hours is considered case by case and may carry additional fees.',
    'What is the cancellation policy?': '- Workstation, Private Alcove and Meeting Room bookings may be cancelled up to **48 hours** before the start time for a full refund (or the day/hours returned to your pass). Inside 48 hours bookings are non-refundable.\n- Multi-day packs are non-refundable, but a pack that has never been used can be transferred to someone you refer.\n- Event Spaces: the deposit (food & beverage plus 20% of the rest) is non-refundable. The remaining balance is refunded in full if cancelled 48 hours or more before the event.\n- No refunds or credits are given for no-shows or early departures.\n\nSee the full [Spaces Policy](/spaces-policy).',
    'How many people can attend an event?': '- **Maximum capacity:** up to **25 people** in either the Inner Courtyard or the Long Courtyard.\n- Final capacity approval depends on the seating/standing layout and the nature of the event.\n\nAll attendees must be included in the approved event details.',
}
changes = []
for pg in pages:
    for b in pg['blocks']:
        if b['type'] == 'faq':
            for it in b['data']['items']:
                if it['q'] in ALIGN and it['a'] != ALIGN[it['q']]:
                    changes.append({'page': '/' + pg['slug'], 'question': it['q'], 'was': it['a'], 'now': ALIGN[it['q']]})
                    it['a'] = ALIGN[it['q']]
json.dump(pages, open(os.path.join(OUT, 'pages.json'), 'w'), indent=1, ensure_ascii=False)
json.dump(changes, open(os.path.join(OUT, 'content_changes.json'), 'w'), indent=1, ensure_ascii=False)
print('aligned', len(changes))
