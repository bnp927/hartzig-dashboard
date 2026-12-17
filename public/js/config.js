// =====================================================================
//  ONLINE SETTINGS
//
//  Where the shared data and sign-ins live (Supabase).
//  These two values are meant to be public: they only let the app ask
//  Supabase questions. What each person may see or change is decided
//  by rules inside Supabase itself, based on who is signed in.
// =====================================================================
window.HeartzigConfig = {
  supabaseUrl: 'https://ptaptzjuffyrdcmupmlq.supabase.co',
  supabaseKey: 'sb_publishable_K0_2dytMt63N5xe8Dzb5vw_BdvjmTo9',
  // Profile names become name@heartzig.local behind the scenes. No email is ever sent.
  loginDomain: 'heartzig.local',
};
