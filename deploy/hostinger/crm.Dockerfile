FROM node:24.22.0-bookworm-slim@sha256:a5f4366e834695d5f363b920c104953a535d3a9864d1bdf74566a0ebe01daee5 AS ui
WORKDIR /src/web
COPY apps/crm/web/package*.json ./
RUN npm ci
COPY apps/crm/web/ ./
RUN npm run build

FROM mcr.microsoft.com/dotnet/sdk:10.0.405-noble@sha256:aff8e56307cc2389d1b07d60a2d9512402361d445be6e24630e1edf89ae50bcd AS build
WORKDIR /src
COPY apps/crm/ ./
RUN dotnet publish src/Hosts/Crm.Web/Crm.Web.csproj -c Release -o /out/web \
    && dotnet publish src/Hosts/Crm.Worker/Crm.Worker.csproj -c Release -o /out/worker
COPY --from=ui /src/src/Hosts/Crm.Web/wwwroot/ /out/web/wwwroot/

FROM mcr.microsoft.com/dotnet/aspnet:10.0.16-noble@sha256:e4f02c02f087efd118ac2d279306df7ef2c686945dd9e42e53a5666564830cd7 AS web
WORKDIR /app
COPY --from=build /out/web/ ./
USER 1654:1654
EXPOSE 8080
ENTRYPOINT ["dotnet", "Crm.Web.dll"]

FROM mcr.microsoft.com/dotnet/aspnet:10.0.16-noble@sha256:e4f02c02f087efd118ac2d279306df7ef2c686945dd9e42e53a5666564830cd7 AS worker
WORKDIR /app
COPY --from=build /out/worker/ ./
USER 1654:1654
EXPOSE 8080
ENTRYPOINT ["dotnet", "Crm.Worker.dll"]
