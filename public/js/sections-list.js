// =====================================================================
//  THE SECTION LIST
//
//  Every section of the app is one file in the "sections" folder.
//  This list says which ones to load, and in what order they show
//  in the menu on the left. A section can also live inside another
//  page instead of having its own tab (it says hidden: true and
//  partOf: 'calendar', for example).
//
//  To add a new section (for example a gig calendar):
//    1. Copy  sections/_template.js  to  sections/gigs.js
//    2. Add 'gigs' to this list
//    3. Refresh Safari
// =====================================================================

Heartzig.sectionFiles = [
  'home',
  'events',
  'calendar',
  'tasks',      // the launch plan: no tab, it lives on the Calendar
  'reminders',  // no tab: reminders live on the Calendar
  'money',
  'billing',    // gig payments and prices: no tab, they live on Money
  'contacts',
  'docs',
];
