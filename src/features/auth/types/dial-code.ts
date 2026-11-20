/** Un pays de la liste des indicatifs de l'inscription (lue dans la table `countries`). */
export type DialCodeOption = {
  /** Code ISO 3166-1 alpha-2 : identifie le pays (plusieurs pays peuvent partager un indicatif). */
  iso2: string;
  /** Indicatif téléphonique international, sans « + » (« 221 »). */
  dialCode: string;
  /** Texte de l'option, dans la langue de la page : « Sénégal (+221) ». */
  label: string;
};
