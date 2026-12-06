import { HttpHeaders } from '@angular/common/http';
import { Capacitor } from '@capacitor/core';

/**
 * Envoi de fichiers (FormData) depuis l'application Android.
 *
 * Le projet active CapacitorHttp (capacitor.config.ts) : sur le téléphone, les
 * requêtes HTTP ne passent pas par le WebView mais par du code Java natif.
 * Ce code natif (CapacitorHttpUrlConnection.setRequestBody) n'écrit AUCUN corps
 * de requête si l'en-tête Content-Type est absent. Or, avec un FormData, Angular
 * ne met jamais ce Content-Type (dans un navigateur, c'est le navigateur qui
 * l'ajoute tout seul). Résultat : le fichier audio n'était jamais envoyé et le
 * backend répondait « No file provided ».
 *
 * Sur mobile, on fournit donc nous-mêmes le Content-Type avec une « boundary »
 * (le séparateur entre les champs du multipart) ; le code natif la réutilise
 * pour construire le corps. Dans un navigateur, on ne touche à rien.
 */
export function multipartHeaders(headers?: HttpHeaders): HttpHeaders | undefined {
  if (!Capacitor.isNativePlatform()) {
    return headers;
  }
  const boundary = `----RecapifyBoundary${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
  return (headers ?? new HttpHeaders()).set('Content-Type', `multipart/form-data; boundary=${boundary}`);
}
