import { inject } from "@angular/core";
import { Router, Routes } from "@angular/router";
import { usuario } from "./db";
import { CalendarioComponent } from "./calendario/calendario.component";
import { EquipamentosComponent } from "./equipamentos/equipamentos.component";
import { ImportarFotosComponent } from "./fotos/importar-fotos.component";
import { HistoricoComponent } from "./historico/historico.component";
import { UsuariosComponent } from "./usuarios/usuarios.component";
import { LocaisComponent } from "./locais/locais.component";
import { OsFormComponent } from "./os/os-form.component";
import { OsImpressaoComponent } from "./os/os-impressao.component";
import { OsListaComponent } from "./os/os-lista.component";
import { PessoasComponent } from "./pessoas/pessoas.component";
import { RafaelComponent } from "./rafael/rafael.component";
import { VeiculosComponent } from "./veiculos/veiculos.component";

// Sair da OS com alterações não salvas: pergunta se quer guardar um rascunho.
const sairDaOs = [(os: OsFormComponent) => os.podeSair()];

// Um acervo e uma lista de OS para as duas empresas.
export const routes: Routes = [
  { path: "", redirectTo: "os", pathMatch: "full" },

  { path: "os", component: OsListaComponent },
  { path: "os/nova", component: OsFormComponent, canDeactivate: sairDaOs },
  { path: "os/:id", component: OsFormComponent, canDeactivate: sairDaOs },
  { path: "os/:id/imprimir", component: OsImpressaoComponent },
  { path: "calendario", component: CalendarioComponent },
  { path: "acervo", component: EquipamentosComponent },
  { path: "acervo/fotos", component: ImportarFotosComponent },
  { path: "rafael", component: RafaelComponent, canActivate: [() => !!usuario()?.agendaRafael || inject(Router).parseUrl("/os")] },

  { path: "veiculos", component: VeiculosComponent },
  { path: "pessoas", component: PessoasComponent },
  { path: "locais", component: LocaisComponent },
  { path: "historico", component: HistoricoComponent },
  { path: "usuarios", component: UsuariosComponent },
];
