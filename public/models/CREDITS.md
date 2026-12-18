# Modelli 3D: fonti e licenze

I modelli sono usati dal configuratore come forme neutre: texture e materiali originali sono stati
rimossi (la grafica viene proiettata dalla piattaforma) e la geometria è stata centrata, scalata,
semplificata e compressa (`scripts/models/optimize.mjs`); le normali sono orientate verso l'esterno
(`scripts/models/orient_normals.mjs`). I crediti sono pubblicati anche nella
pagina del sito `/crediti`.

| File | Modello originale | Autore | Licenza |
| --- | --- | --- | --- |
| `jersey.glb` | shirt.glb (CLO) | Prashant Verma | MIT, vedi `LICENSE-jersey.txt` |
| `tank.glb` | shirt.glb (CLO), derivato da `jersey.glb` | Prashant Verma | MIT, vedi `LICENSE-jersey.txt` |
| `cap_sleeve.glb` | shirt.glb (CLO), derivato da `jersey.glb` | Prashant Verma | MIT, vedi `LICENSE-jersey.txt` |
| `shorts.glb` | [man shorts](https://sketchfab.com/3d-models/man-shorts-9f872504291644d8b05c0b85702d019e) | MalahovaVladislava | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `short_shorts.glb` | [man shorts](https://sketchfab.com/3d-models/man-shorts-9f872504291644d8b05c0b85702d019e), derivato da `shorts.glb` | MalahovaVladislava | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `track_jacket.glb` | [Adidas Jacket](https://sketchfab.com/3d-models/adidas-jacket-237d3ea13cba4b059e513557aae3cf74) | Won Woo Lee | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `track_pants.glb` | [Dillard, Darren Joggers](https://sketchfab.com/3d-models/dillard-darren-joggers-1f6f7318f9364456b8d58c1eaf71762b) | darrendillard1 | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `polo.glb` | [T-shirt Polo Lengan Pendek](https://sketchfab.com/3d-models/t-shirt-polo-lengan-pendek-74c33d16b31346f1a46a55c3ec8e8a78) | Ikal.Ichwan | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `longsleeve.glb` | [Dickies Long Sleeve Shirt](https://sketchfab.com/3d-models/dickies-long-sleeve-shirt-f6f27327fbaf423081ae9da8e5dc109e) | Kodie Russell | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `puffer.glb` | [men s black puffy jacket](https://sketchfab.com/3d-models/men-s-black-puffy-jacket-587515ac17ad49db9541ff7c0c06affb) | funlab117 | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `jacket.glb` | [Hooded Jacket](https://sketchfab.com/3d-models/hooded-jacket-562280813fa74612a89369d4b791e011) | ArtDevice | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `hoodie.glb` | [Hoodie](https://sketchfab.com/3d-models/hoodie-97611a53e3b846f69e0655b210f72b2f) | Virtual Pandora | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `backpack.glb` | [Minimalist backpack](https://sketchfab.com/3d-models/minimalist-backpack-13b084b9fb654c6896c98357f838a588) | Jungle Jim | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `leggings.glb` | [FO4 - "CMFRT+" Leggings](https://sketchfab.com/3d-models/fo4-cmfrt-leggings-f07e801ec2124c69ba6e874606c2c8a7) | EvTital | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `socks.glb` | [Socks White](https://sketchfab.com/3d-models/socks-white-8f6b4783895f4a199b9535474000c4d0) | ym052411 | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `skirt.glb` | [18PG204 Golf Skort-Tech Pack and Sew-By](https://sketchfab.com/3d-models/18pg204-golf-skort-tech-pack-and-sew-by-1456a223834941d9ac833c3f49b7dbb9) | sinkevichmary | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |

Modifiche rispetto agli originali: rimozione di texture e materiali, applicazione delle
trasformazioni, normalizzazione (altezza 1, fronte verso +z; il piumino è stato anche raddrizzato perché inclinato nell’originale, lo zaino ruotato di 60° attorno alla verticale, i leggings tagliati a metà coscia con `scripts/models/cut.mjs`; la calza, alta in origine fino a metà polpaccio, è stata allungata fino al ginocchio nel solo tubo della gamba, privata di scritte, etichette e strati interni e affiancata alla sua copia specchiata per formare la coppia, con `scripts/models/sock_pair.mjs`; la canotta è la maglia senza maniche e colletto, ritagliata su scollo e giromanica della dima della canotta con `scripts/models/tank_cut.mjs`; la maglia con manichine è la maglia senza colletto, ritagliata sullo scollo e sulle manichine della sua dima e stretta in larghezza con `scripts/models/cap_sleeve_cut.mjs`; il pantaloncino corto è il pantaloncino accorciato e stretto verso l’orlo sulla sua dima con `scripts/models/shorts_cut.mjs`; le gambe dei due pantaloncini sono poi ricostruite come griglia regolare e simmetrica sulle sezioni del modello, smussate, con vita a fascia e risvolto all’orlo, con `scripts/models/shorts_rebuild.mjs`), semplificazione della mesh,
quantizzazione e compressione meshopt. I nomi di marchi nei titoli originali sono riportati solo
per attribuzione; i modelli non contengono loghi.
