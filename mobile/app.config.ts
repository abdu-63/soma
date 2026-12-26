import type { ConfigContext } from 'expo/config';

// Toute la configuration statique vit dans app.json (nom, slug, plateformes, scheme,
// identifiants, infoPlist). Ce fichier reste un point d'extension pour les futures valeurs
// calculées ou les mods natifs, sans dupliquer de clé ni ajouter de cast.
export default ({ config }: ConfigContext) => config;
