import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { ArrowLeft, Users, Plus, Pencil, KeyRound, CheckCircle2, XCircle } from "lucide-react";
import { AdminShell } from "@/components/admin/AdminShell";
import { Campo } from "@/components/admin/Campo";
import { BotonCargar } from "@/components/admin/BotonCargar";
import { BotonCopiar } from "@/components/admin/BotonCopiar";
import { DialogoConfirmacion } from "@/components/admin/DialogoConfirmacion";
import { useSesion } from "@/components/admin/auth/sesion";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { Usuario, Rol } from "@/lib/domain/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";

const ETIQUETA_ROL: Record<Rol, string> = {
  SA: "Super Admin",
  AD: "Administrador",
  OP: "Operador",
  VAL: "Validador",
  GU: "Guía",
};

// Espejo de NIVEL_ROL del backend: un rol sólo gestiona usuarios de nivel igual o inferior.
const NIVEL_ROL: Record<Rol, number> = { SA: 4, AD: 3, OP: 2, VAL: 1, GU: 0 };
const ROLES = Object.keys(NIVEL_ROL) as Rol[];

export const Route = createFileRoute("/admin/configuracion/usuarios")({
  head: () => ({
    meta: [
      { title: "Usuarios y permisos · Panel" },
      { name: "description", content: "Equipo, roles y accesos." },
    ],
  }),
  component: UsuariosPermisos,
});

interface Credenciales {
  nombre: string;
  correo: string;
  password: string;
}

function UsuariosPermisos() {
  const queryClient = useQueryClient();
  const { usuario: actor } = useSesion();
  const [creando, setCreando] = useState(false);
  const [editando, setEditando] = useState<Usuario | null>(null);
  const [confirmandoReset, setConfirmandoReset] = useState<Usuario | null>(null);
  const [credenciales, setCredenciales] = useState<Credenciales | null>(null);

  const nivelActor = actor ? NIVEL_ROL[actor.rol] : -1;
  const rolesAsignables = ROLES.filter((r) => NIVEL_ROL[r] <= nivelActor);
  const puedeGestionar = (u: Usuario) => nivelActor >= NIVEL_ROL[u.rol];

  const { data: usuarios = [], isLoading } = useQuery({
    queryKey: ["usuarios"],
    queryFn: () => api.admin.usuariosListar(),
  });

  const invalidar = () => queryClient.invalidateQueries({ queryKey: ["usuarios"] });

  const mutationCrear = useMutation({
    mutationFn: (body: { nombre: string; apellido: string; roles: string[] }) =>
      api.admin.usuarioCrear(body),
    onSuccess: (res) => {
      toast.success("Usuario creado");
      setCreando(false);
      setCredenciales({
        nombre: res.usuario.nombre,
        correo: res.usuario.correo,
        password: res.password_temporal,
      });
      void invalidar();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "No pudimos crear el usuario"),
  });

  const mutationActualizar = useMutation({
    mutationFn: (body: { id: string; nombre: string; roles: string[]; activo: boolean }) =>
      api.admin.usuarioActualizar(body.id, {
        nombre: body.nombre,
        roles: body.roles,
        activo: body.activo,
      }),
    onSuccess: () => {
      toast.success("Usuario actualizado");
      setEditando(null);
      void invalidar();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "No pudimos guardar el usuario"),
  });

  const mutationReset = useMutation({
    mutationFn: (id: string) => api.admin.resetPasswordUsuario(id),
    onSuccess: (res, id) => {
      const u = usuarios.find((x) => x.id === id);
      toast.success("Contraseña regenerada");
      setConfirmandoReset(null);
      if (u) {
        setCredenciales({ nombre: u.nombre, correo: u.correo, password: res.password_temporal });
      }
      void invalidar();
    },
    onError: (e) =>
      toast.error(e instanceof Error ? e.message : "No pudimos regenerar la contraseña"),
  });

  const handleCrear = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    mutationCrear.mutate({
      nombre: String(formData.get("nombre") ?? "").trim(),
      apellido: String(formData.get("apellido") ?? "").trim(),
      roles: [String(formData.get("rol") ?? "OP")],
    });
  };

  const handleEditar = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editando) return;
    const formData = new FormData(e.currentTarget);
    mutationActualizar.mutate({
      id: editando.id,
      nombre: String(formData.get("nombre") ?? "").trim(),
      roles: [String(formData.get("rol") ?? editando.rol)],
      activo: formData.get("activo") === "true",
    });
  };

  return (
    <AdminShell
      titulo="Usuarios y permisos"
      breadcrumb={[
        { label: "Panel", to: "/admin" },
        { label: "Configuración", to: "/admin/configuracion" },
        { label: "Usuarios y permisos" },
      ]}
    >
      <div className="mx-auto w-full max-w-5xl">
        <Link
          to="/admin/configuracion"
          className="mb-4 inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Volver a configuración
        </Link>

        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">
            Gestiona el equipo, roles y accesos al sistema
          </p>
          <Button
            type="button"
            className="min-h-11 w-full sm:w-auto"
            onClick={() => setCreando(true)}
          >
            <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
            Nuevo usuario
          </Button>
        </div>

        <div className="space-y-4">
          {isLoading ? (
            <div className="space-y-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-32 animate-pulse rounded-2xl bg-muted" />
              ))}
            </div>
          ) : usuarios.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center">
              <Users className="mx-auto h-12 w-12 text-muted-foreground" aria-hidden="true" />
              <p className="mt-4 text-sm text-muted-foreground">No hay usuarios configurados</p>
            </div>
          ) : (
            usuarios.map((usuario) => (
              <div
                key={usuario.id}
                className="rounded-2xl border border-border bg-card p-6 shadow-card"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1">
                    <div className="flex items-center gap-3">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                        <Users className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <div>
                        <h3 className="text-lg font-bold text-foreground">{usuario.nombre}</h3>
                        <p className="text-sm text-muted-foreground">{usuario.correo}</p>
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap gap-2">
                      <Badge variant="outline">{ETIQUETA_ROL[usuario.rol]}</Badge>
                      {usuario.debe_cambiar_password ? (
                        <Badge variant="secondary" className="min-h-8">
                          Debe cambiar contraseña
                        </Badge>
                      ) : null}
                      {usuario.activo ? (
                        <Badge variant="default" className="min-h-8">
                          <CheckCircle2 className="mr-1 h-3 w-3" aria-hidden="true" />
                          Activo
                        </Badge>
                      ) : (
                        <Badge variant="secondary" className="min-h-8">
                          <XCircle className="mr-1 h-3 w-3" aria-hidden="true" />
                          Inactivo
                        </Badge>
                      )}
                    </div>
                  </div>

                  {puedeGestionar(usuario) ? (
                    <div className="flex shrink-0 items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        title="Regenerar contraseña"
                        onClick={() => setConfirmandoReset(usuario)}
                      >
                        <KeyRound className="h-4 w-4" aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        title="Editar usuario"
                        onClick={() => setEditando(usuario)}
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </div>
                  ) : null}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Alta de usuario: correo corporativo + contraseña temporal se generan en el servidor */}
        <Dialog open={creando} onOpenChange={(abierto) => !abierto && setCreando(false)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Nuevo usuario</DialogTitle>
              <DialogDescription>
                Se generará un correo corporativo @escapatetour.app y una contraseña temporal que se
                muestra una sola vez.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleCrear} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Campo id="nombre" label="Nombre" type="text" placeholder="Ej: María" required />
                <Campo
                  id="apellido"
                  label="Apellido"
                  type="text"
                  placeholder="Ej: González"
                  required
                />
              </div>

              <Campo
                id="rol"
                label="Rol"
                type="select"
                defaultValue={rolesAsignables.includes("OP") ? "OP" : rolesAsignables[0]}
                required
              >
                {rolesAsignables.map((rol) => (
                  <option key={rol} value={rol}>
                    {ETIQUETA_ROL[rol]} ({rol})
                  </option>
                ))}
              </Campo>

              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setCreando(false)}>
                  Cancelar
                </Button>
                <BotonCargar
                  type="submit"
                  cargando={mutationCrear.isPending}
                  textoCargando="Creando..."
                >
                  Crear usuario
                </BotonCargar>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        {/* Edición: nombre, rol y estado. El correo corporativo no se edita. */}
        <Dialog open={!!editando} onOpenChange={(abierto) => !abierto && setEditando(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Editar usuario</DialogTitle>
              <DialogDescription>
                {editando?.correo} — el correo corporativo no se puede cambiar.
              </DialogDescription>
            </DialogHeader>
            {editando ? (
              <form onSubmit={handleEditar} className="space-y-4">
                <Campo
                  id="edit-nombre"
                  name="nombre"
                  label="Nombre completo"
                  type="text"
                  defaultValue={editando.nombre}
                  required
                />

                <Campo
                  id="edit-rol"
                  name="rol"
                  label="Rol"
                  type="select"
                  defaultValue={editando.rol}
                  required
                >
                  {rolesAsignables.map((rol) => (
                    <option key={rol} value={rol}>
                      {ETIQUETA_ROL[rol]} ({rol})
                    </option>
                  ))}
                </Campo>

                <Campo
                  id="edit-activo"
                  name="activo"
                  label="Estado"
                  type="select"
                  defaultValue={editando.activo ? "true" : "false"}
                  required
                >
                  <option value="true">Activo</option>
                  <option value="false">Inactivo</option>
                </Campo>

                <DialogFooter>
                  <Button type="button" variant="outline" onClick={() => setEditando(null)}>
                    Cancelar
                  </Button>
                  <BotonCargar
                    type="submit"
                    cargando={mutationActualizar.isPending}
                    textoCargando="Guardando..."
                  >
                    Guardar
                  </BotonCargar>
                </DialogFooter>
              </form>
            ) : null}
          </DialogContent>
        </Dialog>

        {/* Regenerar contraseña temporal */}
        <DialogoConfirmacion
          abierto={!!confirmandoReset}
          onAbiertoCambia={(abierto) => {
            if (!abierto && !mutationReset.isPending) setConfirmandoReset(null);
          }}
          titulo="Regenerar contraseña"
          descripcion={`Se generará una contraseña temporal nueva para ${confirmandoReset?.nombre ?? "el usuario"}. Deberá cambiarla en su próximo inicio de sesión.`}
          textoConfirmar="Generar contraseña"
          cargando={mutationReset.isPending}
          onConfirmar={() => confirmandoReset && mutationReset.mutate(confirmandoReset.id)}
        />

        {/* Credenciales de un solo uso (alta o regeneración) */}
        <Dialog open={!!credenciales} onOpenChange={(abierto) => !abierto && setCredenciales(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Credenciales generadas</DialogTitle>
              <DialogDescription>
                Entrégaselas a {credenciales?.nombre ?? "el usuario"}. Esta pantalla no se puede
                volver a mostrar: anótalas o cópialas ahora.
              </DialogDescription>
            </DialogHeader>
            {credenciales ? (
              <div className="space-y-3">
                <div className="rounded-xl border border-border bg-muted/40 p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Correo de acceso
                  </p>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <p className="font-mono text-sm font-semibold text-foreground">
                      {credenciales.correo}
                    </p>
                    <BotonCopiar
                      valor={credenciales.correo}
                      variant="outline"
                      size="sm"
                      mensaje="Correo copiado"
                    >
                      Copiar
                    </BotonCopiar>
                  </div>
                </div>
                <div className="rounded-xl border border-border bg-muted/40 p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Contraseña temporal
                  </p>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <p className="font-mono text-sm font-semibold text-foreground">
                      {credenciales.password}
                    </p>
                    <BotonCopiar
                      valor={credenciales.password}
                      variant="outline"
                      size="sm"
                      mensaje="Contraseña copiada"
                    >
                      Copiar
                    </BotonCopiar>
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">
                  El usuario deberá cambiar esta contraseña la primera vez que entre al panel.
                </p>
              </div>
            ) : null}
            <DialogFooter>
              <Button type="button" onClick={() => setCredenciales(null)}>
                Entendido
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </AdminShell>
  );
}
