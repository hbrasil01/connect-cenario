// O banco fica no Turso (nuvem) e é acessado direto pelo front; o Rust só abre a janela.

/// Impressão no Mac. O comando de impressão do Tauri zera as margens do papel, e WebKits antigos
/// ignoram a margem de @page do CSS; aqui a margem de 10 mm vai direto para o sistema.
#[cfg(target_os = "macos")]
#[tauri::command]
fn imprimir_mac(janela: tauri::WebviewWindow) -> Result<(), String> {
    const MARGEM: f64 = 10.0 * 72.0 / 25.4; // 10 mm em pontos
    janela
        .with_webview(|w| {
            // Segurança: roda na thread principal, e o ponteiro é o WKWebView vivo desta janela.
            unsafe {
                let webview = &*w.inner().cast::<objc2_web_kit::WKWebView>();
                let Some(janela) = webview.window() else { return };
                let info = objc2_app_kit::NSPrintInfo::sharedPrintInfo();
                info.setTopMargin(MARGEM);
                info.setRightMargin(MARGEM);
                info.setBottomMargin(MARGEM);
                info.setLeftMargin(MARGEM);
                let operacao = webview.printOperationWithPrintInfo(&info);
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
