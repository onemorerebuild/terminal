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
  scripts.chain.exec = ''
    nohup setsid "$DEVENV_ROOT/tools/chain.sh" "$@" > /tmp/chain.out 2>&1 < /dev/null &
    sleep 2
    cat /tmp/chain.out
  '';
  scripts.finish.exec = ''"$DEVENV_ROOT/tools/finish.sh" "$@"'';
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
  enterTest = "cargo test --workspace";

  # https://devenv.sh/git-hooks/
  # git-hooks.hooks.shellcheck.enable = true;

  # See full reference at https://devenv.sh/reference/options/
}
