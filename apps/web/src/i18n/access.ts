/** Long English dictionary keys shared by the first-run screens and locale files. */
export const accessCopy = {
  setup:
    "First time using SmartEx? Enter the setup token, then choose a password of at least 12 characters.",
  hint: "Setup runs once for this installation. Copy the token from the private file at the path shown in the API terminal. The token never appears in logs. SmartEx stores no plaintext password.",
  checking:
    "SmartEx is reading the installation state. Setup stays hidden until the service confirms it.",
  outage:
    "The service or database is temporarily unavailable. Setup stays closed until SmartEx can read the installation state, so an existing password is never overwritten.",
  welcome: "Welcome back. Enter your password to continue using SmartEx.",
  localExit: "Signed out in this browser. The server did not confirm the sign-out.",
  agreement: "I have read and agree to the Terms of Use",
  review:
    "Provisional terms text for review. Agreeing records the acknowledgement in this form only.",
  scope:
    "These terms are provisional and awaiting owner approval. They describe how this installation handles access and nothing more.",
  owner:
    "SmartEx runs on one installation with one owner. The setup token proves control of that installation and is shown once, through a protected operator channel.",
  password:
    "The owner password is stored as a one-way hash. SmartEx never shows it again and never writes it to logs, URLs, analytics or browser storage.",
  signOut:
    "Signing out clears private view state in this browser. Appearance and language choices stay local to the browser and are not part of a server backup.",
  preview:
    "Replace this text with approved terms before first-run acceptance. This preview records the acknowledgement in the form only.",
} as const;
