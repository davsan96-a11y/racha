# ¡Racha!

Juego de cartas original de arriesgar o plantarse, a partir de 2 jugadores (recomendado 3 o más), sin límite, cada uno con su móvil.

**URL pública:** https://davsan96-a11y.github.io/racha/

## Reglas

- **Baraja (54 cartas):** números del 1 al 10 en 4 colores (rojo, azul, verde, morado) y 14 especiales.
- Por turnos, cada uno **roba** una carta o **se planta** con lo que lleva.
- Cada número que robes tiene que ser **mayor que tu último número** o **del mismo color**. Si no,
  **revientas** y esta ronda sumas 0.
- Especiales:
  - 🛡️ **Escudo**: te salva del próximo reventón (la carta mala se descarta).
  - ✖️2 **Doble**: tus puntos de la ronda ×2.
  - 🎯 **Reto**: eliges a alguien que siga en juego (o a ti) y roba una carta ya.
  - 🃏 **Comodín**: vale 0 y la siguiente carta es libre.
- 🌈 **Arcoíris**: +10 si te plantas con números de los 4 colores.
- La ronda acaba cuando todos se han plantado o han reventado. Gana quien llegue a la meta (100/150/200).
- En tu turno ves el **riesgo de reventar** calculado con las cartas que ya se ven en la mesa.

## Cómo está hecho

- Mismo stack que ¡Clavado! y La Sobremesa: Vite + React + TypeScript, Supabase `chispa` (prefijo `rch_`),
  GitHub Pages.
- **Toda la lógica va en el servidor** (`supabase/migrations/001_rch_schema.sql`): baraja, turnos,
  reventones, especiales y puntos. La baraja nunca sale del servidor, así que nadie puede ver qué carta
  viene. Las acciones llevan la ronda y comprueban el turno (un doble toque no roba dos cartas).
- El anfitrión puede plantar a alguien que no responde.

## Pruebas

`npx playwright test`: partidas simuladas completas de 4 jugadores comprobando cada mano contra las reglas
(reventones, escudo, reto, doble, arcoíris, totales, fin de partida, turnos), y una partida real con 3
móviles en Chromium y WebKit.

## Borrar los datos

```sql
delete from rch_rooms;  -- solo las partidas (SQL Editor de Supabase, proyecto chispa)
```
