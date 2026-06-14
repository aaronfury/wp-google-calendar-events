# WP Google Calendar Events Plugin
> **__NOTE:__** This is largely vibe-coded, so I'm sincerely sorry to anyone whose code and/or water has been stolen and ingested in the horrible AI nightmare that spat this out. I hate AI, truly. But it is admittedly useful when I don't have time to figure all this out and re-invent the wheel. Anyway, I'm sorry.

## Installation & Setup Guide

### 1. Install Prerequisites

- **Node.js** (v18 or later) and **npm** (v9 or later)
- **WordPress** 6.1 or later
- **PHP** 7.4 or later

---

### 2. Build the Plugin

```bash
# Navigate to the plugin directory
cd wp-content/plugins/google-calendar-events

# Install npm dependencies
npm install

# Build for production
npm run build

# OR watch for changes during development
npm run start
```

This compiles `src/` into `build/` (JavaScript, CSS, and a copied `block.json`).

---

### 3. Activate the Plugin

1. In your WordPress admin, go to **Plugins → Installed Plugins**
2. Find **WP Google Calendar Events List** and click **Activate**

---

### 4. Add the Block to a Page or Post

1. Edit any page or post
2. Click the **+** block inserter and search for **"Calendar Events"**
3. Insert the block — it appears under the **Widgets** category

---

### 5. Configure the Block (Editor Sidebar)

Open the block settings by clicking the block, then expand the sidebar panels:

#### Panel: Calendar Source

Choose one of two source types:

**Option A — Google Calendar API**
- Set **Source Type** to "Google Calendar API"
- Enter your **Calendar ID** (see section 6 below)
- Enter your **API Key** (see section 7 below)

**Option B — Public ICS File URL**
- Set **Source Type** to "Public ICS File URL"
- Enter the full HTTPS URL of any publicly accessible `.ics` file
  (e.g. a Google Calendar public ICS link, Outlook export, etc.)

#### Panel: Event Filtering
- Toggle **Enable event filter** on to filter which events appear
- For API source: choose the field to filter on (Title, Description, or Location)
- Toggle **Exact match** to require an exact (case-insensitive) match vs. a substring match
- Enter the **Filter text** (leave blank to show all events)

#### Panel: Visible Fields
Toggle which fields to display: Title, Date, Time, Location, Description.

#### Panel: Layout & Pagination
- **Layout style**: List (full-width cards) or Compact (with a date badge on the left)
- **Date format**: Choose from several common formats
- **Events per page**: 1–50 events per paginated page
- **Show past events**: When on, events prior to today are also included

---

### 6. Finding Your Google Calendar ID

1. Go to [calendar.google.com](https://calendar.google.com)
2. In the left sidebar, hover over the calendar you want to embed and click the three-dot menu **⋮**
3. Click **Settings and sharing**
4. Scroll down to **Integrate calendar**
5. Copy the **Calendar ID** — it usually looks like one of:
   - `yourname@gmail.com` (for your primary calendar)
   - `abc123def456@group.calendar.google.com` (for other calendars)
6. **Important:** Under "Access permissions for events", enable **"Make available to public"** so the API key can read it without OAuth.

---

### 7. Creating a Google Cloud API Key

1. Go to the [Google Cloud Console](https://console.cloud.google.com/)
2. Create a new project (or select an existing one)
3. Go to **APIs & Services → Library**
4. Search for **"Google Calendar API"** and click **Enable**
5. Go to **APIs & Services → Credentials**
6. Click **Create Credentials → API key**
7. Copy the generated key

#### Securing the API Key (Recommended)

After creating the key, click **Edit API key** and apply these restrictions:

- **Application restrictions**: Select "HTTP referrers (websites)" and add your site's domain (e.g. `*.yourdomain.com/*`)
- **API restrictions**: Select "Restrict key" → choose **Google Calendar API**

This ensures the key can only be used from your website and only for Calendar reads.

> **Note:** The API key is stored in the block's attributes (WordPress post content). Only users with the `edit_posts` capability can see post content markup. For extra security, use a restricted key as described above.

---

### 8. Finding a Google Calendar's Public ICS URL

If you prefer not to use the API, you can use the ICS URL:

1. Follow steps 1–5 from section 6
2. In **Integrate calendar**, copy the **Secret address in iCal format** URL (for private calendars) or the **Public address in iCal format** (for public calendars)
3. Paste this into the block's **ICS File URL** field

---

### 9. Frontend Features

Once configured, each event card displays:

- Event title, date, time, location, and/or description (per your settings)
- **Add to Google Calendar** — opens Google Calendar's "Add Event" dialog
- **Add to Outlook** — opens Outlook.com's compose event dialog
- **Add to Yahoo** — opens Yahoo Calendar's add event dialog
- **Download .ics** — generates and downloads a standard ICS file (works in Apple Calendar, Thunderbird, Outlook desktop, and any other iCal-compatible app)
- **Month selector** — jump to any month that has events
- **Pagination** — navigate through events N per page

---

### 10. Caching

Events are cached using WordPress transients for **15 minutes** to avoid excessive API calls. To adjust the cache duration, add a filter to your theme's `functions.php`:

```php
// Cache events for 30 minutes
add_filter( 'gcal_events_cache_duration', function( $duration, $source_type ) {
    return 30 * MINUTE_IN_SECONDS;
}, 10, 2 );
```

To manually clear the cache, deactivate and reactivate the plugin, or use a caching plugin's "Clear all transients" tool.

---

### 11. Custom CSS

All elements carry semantic BEM-style class names prefixed with `gcal-events-`. You can override styles in your theme's Additional CSS (Appearance → Customize → Additional CSS) or a child theme stylesheet.

**Changing button colours:**

```css
/* Change the Google Calendar button colour */
.gcal-events-btn--google {
    background-color: #1a73e8;
    border-color: #1a73e8;
}

/* Override via CSS custom property on the block wrapper */
.gcal-events-block {
    --gcal-color-google: #1a73e8;
    --gcal-border-radius: 8px;
}
```

**Available custom properties** (set on `.gcal-events-block`):

| Property | Default | Description |
|---|---|---|
| `--gcal-color-google` | `#4285f4` | Google button colour |
| `--gcal-color-outlook` | `#0078d4` | Outlook button colour |
| `--gcal-color-yahoo` | `#720e9e` | Yahoo button colour |
| `--gcal-border-color` | `#e1e4e8` | Card border colour |
| `--gcal-border-radius` | `6px` | Card corner radius |
| `--gcal-item-padding` | `1.25em` | Card inner padding |
| `--gcal-btn-font-size` | `0.78em` | Button font size |

---

### 12. Troubleshooting

| Problem | Solution |
|---|---|
| "Google Calendar API returned HTTP 403" | The calendar is not set to public, or the API key is wrong / lacks Calendar API access |
| "Google Calendar API returned HTTP 400" | The Calendar ID is incorrect |
| "The URL does not appear to contain a valid ICS file" | Verify the URL returns an ICS response and starts with `BEGIN:VCALENDAR` |
| Events not refreshing | Clear WordPress transients or wait 15 minutes for the cache to expire |
| ICS download button does nothing | The `.ics` download requires JavaScript; ensure JS is enabled |
| Block preview blank in editor | Check that `npm run build` completed without errors and the `build/` directory exists |
