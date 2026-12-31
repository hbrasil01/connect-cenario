// O banco fica no Turso (nuvem) e é acessado direto pelo front; o Rust só abre a janela.

/// Impressão no Mac. O comando de impressão do Tauri zera as margens do papel, e WebKits antigos
/// ignoram a margem de @page do CSS; aqui a margem vai direto para o sistema: 10 mm na OS, zero no
/// orçamento (o fundo escuro cobre a folha). `nome` é o nome sugerido para o arquivo PDF.
#[cfg(target_os = "macos")]
#[tauri::command]
fn imprimir_mac(
    janela: tauri::WebviewWindow,
    margem_mm: Option<f64>,
    nome: Option<String>,
) -> Result<(), String> {
    const PONTOS_POR_MM: f64 = 72.0 / 25.4;
    let margem = margem_mm.unwrap_or(10.0) * PONTOS_POR_MM;
    janela
        .with_webview(move |w| {
            // Segurança: roda na thread principal, e o ponteiro é o WKWebView vivo desta janela.
            unsafe {
                let webview = &*w.inner().cast::<objc2_web_kit::WKWebView>();
                let Some(janela) = webview.window() else { return };
                let info = objc2_app_kit::NSPrintInfo::sharedPrintInfo();
                info.setPaperSize(objc2_foundation::NSSize::new(210.0 * PONTOS_POR_MM, 297.0 * PONTOS_POR_MM)); // A4
                info.setTopMargin(margem);
                info.setRightMargin(margem);
                info.setBottomMargin(margem);
                info.setLeftMargin(margem);
                let operacao = webview.printOperationWithPrintInfo(&info);
                if let Some(nome) = &nome {
                    operacao.setJobTitle(Some(&objc2_foundation::NSString::from_str(nome)));
                }
                operacao.setCanSpawnSeparateThread(true);
                operacao.runOperationModalForWindow_delegate_didRunSelector_contextInfo(
                    &janela,
                    None,
                    None,
                    std::ptr::null_mut(),
                );
            }
        })
        .map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default().plugin(tauri_plugin_opener::init());
    #[cfg(target_os = "macos")]
    let app = app.invoke_handler(tauri::generate_handler![imprimir_mac]);
    app
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
