{
  pkgs,
  lib,
  config,
  inputs,
  ...
}:

let
  checkCode = pkgs.writeShellScript "check-code" ''
    failed=0
    if ! cargo fmt --all --check; then
      echo "Wrong format. Run 'cargo fmt' and add the changes."
      failed=1
    fi
    if ! cargo clippy --workspace --all-targets -- -D warnings; then
      cat <<'END'
    What to do instead:
      unwrap, expect     pass the error on with ?, or handle it. Tests may use them.
      thrown away        handle the error or pass it on. When nothing has to be done,
                         say for which failure, with a match or is_err().
      switched off       solve the warning, else #[expect(<lint>, reason = "<why>")].
      unfulfilled mark   remove the #[expect], it is not needed any more.
      too many lines     split the function by what it does.
    Examples: .pi/team/skills/writing-rust/rules/
    END
      failed=1
    fi
    exit $failed
  '';
  # All worktrees share one hook. A branch from before the check has nothing to run,
  # and a new worktree only gets its config from devenv shell.
  preCommit = pkgs.writeShellScript "pre-commit" ''
    grep -qs check-code devenv.nix || exit 0
    exec devenv --quiet shell -- prek run
  '';
in
{
  # https://devenv.sh/basics/
  env.GREET = "devenv";

  # https://devenv.sh/packages/
  packages = [
    pkgs.git
    pkgs.fontconfig
    pkgs.libxkbcommon
    pkgs.cage
    pkgs.wtype
    pkgs.wl-clipboard
    pkgs.nodejs
    pkgs.yq-go
    inputs.ghostty.packages.${pkgs.stdenv.system}.libghostty-vt
  ];

  env.TERMINAL_CONFIG = "${config.devenv.root}/config.toml";

  env.LD_LIBRARY_PATH = lib.makeLibraryPath [
    pkgs.wayland
    pkgs.vulkan-loader
  ];

  # The CI has no graphics card.
  env.SOFTWARE_VULKAN_DRIVER =
    "${pkgs.mesa}/share/vulkan/icd.d/lvp_icd.${pkgs.stdenv.hostPlatform.parsed.cpu.name}.json";

  # https://devenv.sh/languages/
  languages.rust = {
    enable = true;
    channel = "stable";
    version = "1.101.0";
  };

  # https://devenv.sh/processes/
  # processes.dev.exec = "${lib.getExe pkgs.watchexec} -n -- ls -la";

  # https://devenv.sh/services/
  # services.postgres.enable = true;

  # https://devenv.sh/scripts/
  scripts.start.exec = ''
    if [ "$1" = dev ]; then
      cargo run -p terminal
    else
      cargo run --release -p terminal
    fi
  '';
  scripts.hidden.exec = ''
    WLR_BACKENDS=headless WLR_LIBINPUT_NO_DEVICES=1 exec cage -- "$@"
  '';
  scripts.hello.exec = ''
    echo hello from $GREET
  '';

  # https://devenv.sh/basics/
  enterShell = ''
    hello         # Run scripts directly
    git --version # Use packages
  '';

  # https://devenv.sh/tasks/
  # tasks = {
  #   "myproj:setup".exec = "mytool build";
  #   "devenv:enterShell".after = [ "myproj:setup" ];
  # };

  # https://devenv.sh/tests/
  enterTest = ''
    cargo test --workspace || exit 1
    node --test .pi/extensions/tickets/rules.test.ts || exit 1
    node --test 'engine/**/*.test.ts'
  '';

  # https://devenv.sh/git-hooks/
  git-hooks.hooks.check-code = {
    enable = true;
    name = "format and clippy";
    entry = "${checkCode}";
    pass_filenames = false;
    always_run = true;
  };
  tasks."devenv:git-hooks:install".exec = lib.mkForce ''
    hooks="$(git rev-parse --path-format=absolute --git-path hooks)"
    install ${preCommit} "$hooks/pre-commit"
    bash "${config.devenv.root}/.pi/extensions/tickets/install-commit-check.sh" ${pkgs.nodejs}/bin/node
  '';

  # See full reference at https://devenv.sh/reference/options/
}
