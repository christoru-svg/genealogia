// Configuration du projet Firebase.
// Console Firebase > Paramètres du projet > Vos applications > Application Web > Configuration.
// Ces valeurs ne sont pas secrètes : la protection vient des règles Firestore (firestore.rules).
// Tant que apiKey est vide (ou avec ?demo dans l'adresse), l'app tourne en mode démo, avec des données gardées sur l'appareil.
// Google Analytics n'est volontairement pas chargé.
export const firebaseConfig = {
  apiKey: 'AIzaSyBBqvHEsIJBiMS3xzsLAtclFai3_Yc9U_U',
  authDomain: 'genealogia-depaola.firebaseapp.com',
  projectId: 'genealogia-depaola',
  storageBucket: 'genealogia-depaola.firebasestorage.app',
  messagingSenderId: '1041621516128',
  appId: '1:1041621516128:web:d687fffc547a3668b3e805'
};

// Identifiant de la personne au centre de l'arbre (sert à compter les générations).
export const ROOT_ID = 'christopher';

// Prénom affiché aux cousins comme personne qui vérifie les propositions.
export const ADMIN_NAME = 'Christopher';
