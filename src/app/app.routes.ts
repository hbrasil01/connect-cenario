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

// Um acervo e uma lista de OS para as duas empresas; a OS é Connect, Cenário ou as duas conforme o material.
export const routes: Routes = [
  { path: "", redirectTo: "os", pathMatch: "full" },

  { path: "os", component: OsListaComponent },
  { path: "os/nova", component: OsFormComponent },
  { path: "os/:id", component: OsFormComponent },
  { path: "os/:id/imprimir", component: OsImpressaoComponent },
  { path: "acervo", component: EquipamentosComponent },
  { path: "rafael", component: RafaelComponent },

  { path: "veiculos", component: VeiculosComponent },
  { path: "pessoas", component: PessoasComponent },
  { path: "locais", component: LocaisComponent },
  { path: "historico", component: HistoricoComponent },
  { path: "usuarios", component: UsuariosComponent },
];
