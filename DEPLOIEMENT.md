# Mise en ligne sur Render avec le domaine akhloubadar.sn

Durée : environ 30 minutes, plus le délai de propagation du domaine (de quelques minutes à 24 h).

## 0. Préalables

- [ ] **Code fusionné dans `main`** : la pull request doit être fusionnée sur GitHub, car Render déploie la branche `main`.
- [ ] **Compte Render** : créé sur https://render.com, de préférence « Sign up with GitHub ».
- [ ] **Carte bancaire** (Visa/Mastercard acceptant les paiements en dollars) : l'offre gratuite n'a pas de disque persistant et effacerait les inscriptions.
- [ ] **Accès à l'espace client Kheweul**, avec la gestion DNS du domaine `akhloubadar.sn`.
- [ ] **E-mail et mot de passe administrateur** choisis : au moins 10 caractères, avec 3 types de caractères parmi minuscules, majuscules, chiffres et symboles.
- [ ] **Déclaration à la CDP** (Commission de Protection des Données Personnelles, https://www.cdp.sn), à faire avant de collecter de vraies données. Le registre contient des numéros de carte d'électeur, de CNI, de téléphone, et l'appartenance à une organisation religieuse, qui est une donnée sensible au sens de la loi n° 2008-12.

## 1. Créer le service sur Render

1. Dans Render : **New → Blueprint**.
2. Autorisez Render à accéder au dépôt GitHub `pafndio/Ahloulaahi`, puis sélectionnez-le.
3. Render lit le fichier `render.yaml` et propose :
   - un service web **akhloubadar**, offre *Standard* (25 $/mois) ;
   - un disque persistant de **1 Go** (0,25 $/mois), monté sur `/var/data`, où se trouve la base de données.
4. Render demande deux valeurs :
   - `ADMIN_EMAIL` : l'e-mail de connexion de l'administrateur, par exemple `admin@akhloubadar.sn` ;
   - `ADMIN_PASSWORD` : le mot de passe provisoire choisi au point 0. Il sert uniquement à créer le compte au premier démarrage.
5. Cliquez sur **Apply**, puis attendez que le déploiement passe à **Live** (2 à 3 minutes).
6. Ouvrez l'adresse fournie, de la forme `https://akhloubadar.onrender.com` :
   - la page d'accueil est à la racine du site ;
   - l'espace sécurisé est sur `/espace/`. Connectez-vous et choisissez votre mot de passe définitif.
7. Créez ensuite les comptes des responsables et des agents de recensement (**Utilisateurs**).

## 2. Brancher le domaine akhloubadar.sn

1. Dans Render : service **akhloubadar → Settings → Custom Domains → Add**.
   - Ajoutez `akhloubadar.sn`, puis `www.akhloubadar.sn`.
   - Render affiche les enregistrements DNS à créer.
2. Dans l'espace client Kheweul, **Gestion DNS** du domaine, créez les enregistrements **exactement comme Render les indique** :

   | Type | Nom | Valeur |
   |---|---|---|
   | `A` | `@` (ou vide) | l'adresse IP donnée par Render (actuellement `216.24.57.1`) |
   | `CNAME` | `www` | `akhloubadar.onrender.com` |

   Supprimez les anciens enregistrements `A` ou `CNAME` existants sur `@` et `www`, par exemple une page de parking.
3. Revenez sur Render et cliquez sur **Verify**. Le certificat HTTPS est créé automatiquement.

Le site est alors en ligne sur **https://akhloubadar.sn** (page d'accueil) et **https://akhloubadar.sn/espace/** (espace sécurisé).

## 3. Après la mise en ligne

- **Sauvegardes** : Render fait une sauvegarde quotidienne du disque, à restaurer depuis le service, onglet **Disks**. Faites aussi un **export CSV** mensuel depuis l'administration (Membres → Exporter CSV) et conservez-le hors ligne, en lieu sûr.
- **Comptes** : créez un compte par responsable (Administration → Utilisateurs), avec le rôle le plus faible nécessaire. Ne partagez jamais le compte administrateur.
- **Mises à jour** : chaque modification fusionnée dans `main` est déployée automatiquement. La base, sur le disque, est conservée.
- **Données de démonstration** : ne lancez pas `npm run seed` en production.

## Mot de passe administrateur oublié

1. Dans Render, ouvrez le service **akhloubadar → Shell**.
2. Tapez :
   ```bash
   npm run reset-admin
   ```
   S'il y a plusieurs administrateurs, ajoutez l'e-mail du compte : `npm run reset-admin -- admin@akhloubadar.sn`.
3. Un **mot de passe provisoire** s'affiche. Connectez-vous avec, puis choisissez-en un nouveau.

Les membres et les autres comptes ne sont pas modifiés. L'opération est inscrite au journal d'activité.

## En cas de problème

| Symptôme | Cause probable |
|---|---|
| Le déploiement échoue avec « Node.js … est trop ancien » | La variable `NODE_VERSION` n'est pas à `22` dans Environment. |
| Le service s'arrête avec « ADMIN_PASSWORD refusé » | Le mot de passe provisoire ne respecte pas les règles (10 caractères, 3 types). Corrigez-le dans **Environment**, puis redéployez. |
| Les inscriptions disparaissent après un redéploiement | Le disque n'est pas monté sur `/var/data`, ou `DB_FILE` ne pointe pas dessus. |
| `akhloubadar.sn` ne répond pas | La propagation DNS est en cours (jusqu'à 24 h), ou il y a une erreur dans les enregistrements Kheweul. |
