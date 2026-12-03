/** Photo telle que le restaurateur la voit : adresse signée de la miniature (durée limitée) et texte alternatif. */
export type PhotoView = {
  id: string;
  alt: string;
  isPrimary: boolean;
  position: number;
  url: string;
  /** Présent si la modération a masqué la photo au public. */
  hidden?: boolean;
};

/** Emplacement d'envoi rendu par le serveur : chemins fixés par lui, jetons d'envoi à usage unique et emplacement signé. */
export type PhotoUploadSlot = {
  slot: string;
  main: { path: string; token: string };
  thumbnail: { path: string; token: string };
};
