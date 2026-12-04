// Configuration du projet Firebase.
// Console Firebase > Paramètres du projet > Vos applications > Application Web > Configuration.
// Ces valeurs ne sont pas secrètes : la protection vient des règles Firestore (firestore.rules).
// Tant que apiKey est vide, l'app tourne en mode démo, avec des données gardées sur l'appareil.
export const firebaseConfig = {
  apiKey: '',
  authDomain: '',
  projectId: '',
  storageBucket: '',
  messagingSenderId: '',
  appId: ''
};

// Identifiant de la personne au centre de l'arbre (sert à compter les générations).
export const ROOT_ID = 'christopher';

// Prénom affiché aux cousins comme personne qui vérifie les propositions.
export const ADMIN_NAME = 'Christopher';
