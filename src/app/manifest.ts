import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Patrex — Université Badji Mokhtar – Annaba",
    short_name: "UBMA Patrex",
    description:
      "Portail opérationnel UBMA de gestion des affectations, réservations de salles, maintenance et patrimoine.",
    start_url: "/",
    display: "standalone",
    background_color: "#f5f6f8",
    theme_color: "#b91c1c",
    icons: [
      {
        src: "/brand/ubma-logo.png",
        sizes: "330x330",
        type: "image/png",
      },
    ],
  };
}
