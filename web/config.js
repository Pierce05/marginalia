// Project configuration. The URL and anon key are PUBLIC by design (Row Level Security protects the data),
// so it is safe to ship them in the website and the extension.
// Leave both empty to run in "bring your own Supabase" mode: the sign-in form then asks for them.
export const CONFIG = {
  supabaseUrl: '',      // e.g. 'https://abcdefgh.supabase.co'
  supabaseAnonKey: '',  // the project's anon / public key. NEVER put the service_role key here.
};
