import { Routes } from "@angular/router";
import { EquipamentosComponent } from "./equipamentos/equipamentos.component";
import { HistoricoComponent } from "./historico/historico.component";
import { UsuariosComponent } from "./usuarios/usuarios.component";
import { LocaisComponent } from "./locais/locais.component";
import { OsFormComponent } from "./os/os-form.component";
import { OsImpressaoComponent } from "./os/os-impressao.component";
import { OsListaComponent } from "./os/os-lista.component";
import { PessoasComponent } from "./pessoas/pessoas.component";
import { RafaelComponent } from "./rafael/rafael.component";
import { VeiculosComponent } from "./veiculos/veiculos.component";

const connect = { marca: "connect" };
const cenario = { marca: "cenario" };

export const routes: Routes = [
  { path: "", redirectTo: "connect/os", pathMatch: "full" },

  { path: "connect/os", component: OsListaComponent, data: connect },
  { path: "connect/os/nova", component: OsFormComponent, data: connect },
  { path: "connect/os/:id", component: OsFormComponent, data: connect },
  { path: "connect/os/:id/imprimir", component: OsImpressaoComponent, data: connect },
  { path: "connect/rafael", component: RafaelComponent },
  { path: "connect/equipamentos", component: EquipamentosComponent, data: connect },

  { path: "cenario/os", component: OsListaComponent, data: cenario },
  { path: "cenario/os/nova", component: OsFormComponent, data: cenario },
  { path: "cenario/os/:id", component: OsFormComponent, data: cenario },
  { path: "cenario/os/:id/imprimir", component: OsImpressaoComponent, data: cenario },
  { path: "cenario/acervo", component: EquipamentosComponent, data: cenario },

  { path: "veiculos", component: VeiculosComponent },
  { path: "pessoas", component: PessoasComponent },
  { path: "locais", component: LocaisComponent },
  { path: "historico", component: HistoricoComponent },
  { path: "usuarios", component: UsuariosComponent },
];
