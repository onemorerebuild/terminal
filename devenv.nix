{
  pkgs,
  lib,
  config,
  inputs,
  ...
}:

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
    pkgs.nodejs
    inputs.ghostty.packages.${pkgs.stdenv.system}.libghostty-vt
  ];

  env.TERMINAL_CONFIG = "${config.devenv.root}/config.toml";

  env.LD_LIBRARY_PATH = lib.makeLibraryPath [
    pkgs.wayland
    pkgs.vulkan-loader
  ];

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
    # Builders do not see the ticket tools.
    if [ -d .pi ]; then node --test .pi/extensions/tickets/rules.test.ts; fi
  '';

  # https://devenv.sh/git-hooks/
  # git-hooks.hooks.shellcheck.enable = true;

  # See full reference at https://devenv.sh/reference/options/
}
