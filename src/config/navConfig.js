export const NAV_POR_ROL = {

  // ── OPERADOR ──────────────────────────────────────────────
  OPERADOR: [
    { label: "Inicio",       path: "/aura/dashboard",     icon: "home"        },
    { label: "Clientes",     path: "/aura/clientes",      icon: "briefcase"   },
    { label: "Pólizas",     path: "/aura/polizas",       icon: "file-text"   },
    { label: "Vencimientos", path: "/aura/vencimientos",  icon: "calendar"    },
    { label: "Renovaciones", path: "/aura/seguimiento-renovaciones", icon: "refresh-cw" },
    { label: "Vendedores",   path: "/aura/vendedores",    icon: "hard-hat"    },
    { label: "Pagos",        path: "/aura/pagos",         icon: "credit-card" },
  ],

  // ── ANALISTA ──────────────────────────────────────────────
  ANALISTA: [
    { label: "Inicio",       path: "/aura/dashboard",    icon: "home"       },
    { label: "Pólizas",      path: "/aura/polizas",      icon: "file-text"  },
    { label: "Vencimientos", path: "/aura/vencimientos", icon: "calendar"   },
    { label: "Renovaciones", path: "/aura/renovaciones", icon: "refresh-cw"},
    { label: "Pagos",        path: "/aura/pagos",        icon: "credit-card"},
    { label: "Reportes",     path: "/aura/reportes",     icon: "bar-chart"  },
  ],

  // ── ADMINISTRACIÓN ────────────────────────────────────────
  ADMINISTRACION: [
    { label: "Inicio",        path: "/aura/dashboard",       icon: "home"       },
    { label: "Pólizas",       path: "/aura/polizas",         icon: "file-text"  },
    { label: "Vencimientos",  path: "/aura/vencimientos",    icon: "calendar"   },
    { label: "Pagos",         path: "/aura/pagos",           icon: "credit-card"},
    { label: "Usuarios",      path: "/aura/usuarios",        icon: "users"      },
    { label: "Edo. Cuenta",   path: "/aura/estado-cuenta",   icon: "table"      },
    { label: "Reportes",      path: "/aura/reportes",        icon: "bar-chart"  },
    { label: "Clientes",      path: "/aura/clientes",        icon: "briefcase"  },
    { label: "Vendedores",    path: "/aura/vendedores",      icon: "hard-hat"   },
    { label: "Formatos",      path: "/aura/formatos",        icon: "ticket"     },
    { label: "Servicios",     path: "/aura/servicios",       icon: "truck"      },
    { label: "Ajustes",       path: "/aura/configuracion",   icon: "tools"      },
  ],

  // ── CABINERO SINIESTROS ───────────────────────────────────
  CABINERO_SINIESTROS: [
    { label: "Inicio",             path: "/aura/dashboard",        icon: "home"       },
    { label: "Reportar siniestro", path: "/aura/siniestros/nuevo", icon: "plus-circle"},
    { label: "Siniestros",         path: "/aura/siniestros",       icon: "siren"  },
    { label: "Pólizas",            path: "/aura/polizas",          icon: "file-text"  },
  ],

  // ── AJUSTADOR ─────────────────────────────────────────────
  AJUSTADOR: [
    { label: "Inicio",         path: "/aura/dashboard",  icon: "home"      },
    { label: "Mis siniestros", path: "/aura/siniestros", icon: "clipboard" },
  ],

  // ── SUPERVISOR SINIESTROS ─────────────────────────────────
  SUPERVISOR_SINIESTROS: [
    { label: "Inicio",      path: "/aura/dashboard",          icon: "home"        },
    { label: "Siniestros",  path: "/aura/siniestros",          icon: "clipboard"   },
    { label: "Costos",      path: "/aura/costos-siniestros",   icon: "credit-card" },
    { label: "Ajustadores", path: "/aura/ajustadores",         icon: "users"       },
    { label: "Reportes",    path: "/aura/reportes-siniestros", icon: "bar-chart"   },
  ],

  // ── VENTAS ────────────────────────────────────────────────
  VENTAS: [
    { label: "Inicio",       path: "/aura/dashboard",           icon: "home"       },
    { label: "Metas",        path: "/aura/ventas-metas",        icon: "bar-chart"  },
    { label: "Reportes",     path: "/aura/ventas-reportes",     icon: "trending-up"},
    { label: "Vendedores",   path: "/aura/ventas-vendedores",   icon: "users"      },
    { label: "Cotizaciones", path: "/aura/ventas-cotizaciones", icon: "file-text"  },
  ],
};
